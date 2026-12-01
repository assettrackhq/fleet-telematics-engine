-- ClickHouse schema for the fleet-telematics-engine telemetry store: the state after every migration.
--
-- Two placeholders, filled in by whoever applies this file:
--   {{DATABASE}}  the database to create the objects in. Pass the same name as
--                 `database` to `createClickhouseTelemetryStore`.
--   {{TTL_DAYS}}  raw-point retention in days (90 is the longest window a UI
--                 offers; 7 suits development). The hourly rollup keeps 730 days.
--
-- Every optional measurement is Nullable. A tracker that sends no fuel level
-- has no fuel level; it did not report an empty tank, and `DEFAULT 0` stored
-- exactly that.
--

CREATE DATABASE IF NOT EXISTS {{DATABASE}};

CREATE TABLE IF NOT EXISTS {{DATABASE}}.telemetry (
    ident            LowCardinality(String),
    timestamp        DateTime64(3) CODEC(DoubleDelta, LZ4),
    lat              Float64 CODEC(Gorilla, LZ4),
    lon              Float64 CODEC(Gorilla, LZ4),
    -- UInt8, so the range is 0-255. `normalizeSpeed` in
    -- src/messageRow.ts clamps to exactly this,
    -- because a value the column refuses fails the whole insert and the
    -- provider redelivers the batch for ever.
    speed            UInt8,
    course           UInt16 CODEC(Delta, LZ4),
    ignition         UInt8,
    altitude         Nullable(Float32) CODEC(Gorilla, LZ4),
    satellites       Nullable(UInt8),
    hdop             Nullable(Float32) CODEC(Gorilla, LZ4),
    gsm_signal       Nullable(UInt8),
    fuel_level       Nullable(Float32) CODEC(Gorilla, LZ4),
    mileage          Nullable(Float64) CODEC(Gorilla, LZ4),
    battery_voltage  Nullable(Float32) CODEC(Gorilla, LZ4),
    external_voltage Nullable(Float32) CODEC(Gorilla, LZ4),
    -- Everything else the device sent, by sensor name. A Map rather than a
    -- second table: at fifteen-odd channels per message a row per channel
    -- would multiply this table by twenty. LowCardinality keys because a fleet
    -- has tens of sensor names and millions of rows.
    sensors          Map(LowCardinality(String), Float64) DEFAULT map(),
    -- When the server wrote the row: the tie-break between two copies of the
    -- same point. Never set by the device.
    ingested_at      DateTime64(3) DEFAULT now64(3) CODEC(DoubleDelta, LZ4),
    -- Lets a read of one sensor's series skip the parts that never saw it.
    INDEX sensor_keys mapKeys(sensors) TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = ReplacingMergeTree(ingested_at)
PARTITION BY toYYYYMMDD(timestamp)
ORDER BY (ident, timestamp)
TTL toDateTime(timestamp) + INTERVAL {{TTL_DAYS}} DAY
-- The window is what makes `insert_deduplication_token` work on a table that
-- is not replicated: a batch retried after a timeout is dropped at insert time
-- instead of being stored twice until a merge.
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1,
         non_replicated_deduplication_window = 1000;

-- One row per tracker, every telemetry column. It is the fallback behind the
-- hot copy in Redis, read as argMax(...) GROUP BY ident, never FINAL. Versioned
-- by `timestamp`, the time the message describes: a tracker flushing an hour of
-- buffered points must not let the newest arrival beat the newest position.
CREATE TABLE IF NOT EXISTS {{DATABASE}}.latest_position (
    ident            LowCardinality(String),
    timestamp        DateTime64(3),
    lat              Float64,
    lon              Float64,
    speed            UInt8,
    course           UInt16,
    ignition         UInt8,
    altitude         Nullable(Float32),
    satellites       Nullable(UInt8),
    hdop             Nullable(Float32),
    gsm_signal       Nullable(UInt8),
    fuel_level       Nullable(Float32),
    mileage          Nullable(Float64),
    battery_voltage  Nullable(Float32),
    external_voltage Nullable(Float32)
)
ENGINE = ReplacingMergeTree(timestamp)
ORDER BY (ident)
TTL toDateTime(timestamp) + INTERVAL {{TTL_DAYS}} DAY;

CREATE MATERIALIZED VIEW IF NOT EXISTS {{DATABASE}}.mv_latest_position
TO {{DATABASE}}.latest_position
AS SELECT
    ident, timestamp, lat, lon, speed, course, ignition, altitude, satellites,
    hdop, gsm_signal, fuel_level, mileage, battery_voltage, external_voltage
FROM {{DATABASE}}.telemetry;

-- Hourly rollup of telemetry, one row per device and hour, fed by a
-- materialised view on every insert into {{DATABASE}}.telemetry.
--
-- It answers what the vehicle list, fleet health and the fuel screens used to
-- read raw points for: how many messages, how fast, how far, and where the fuel
-- level stood. A local day is the sum of its hours.
--
-- What it cannot hold is anything that needs two points at once. A view sees one
-- insert block, a few seconds of points, so it cannot find a refuel or measure a
-- gap. Refuels come from events, and moving time comes from trips.
--
-- Engine hours are the tracker's own counter, kept as the lowest and highest
-- value seen in the hour. They stay NULL when the tracker reports none.
--
-- A retried batch is dropped at the source and, with the dependent-view setting
-- on every insert, here too, so it does not count twice.
--
-- Hourly rows are kept two years, raw points ninety days.

CREATE TABLE IF NOT EXISTS {{DATABASE}}.telemetry_hourly (
    ident              LowCardinality(String),
    hour               DateTime('UTC'),
    points             SimpleAggregateFunction(sum, UInt64),
    speed_sum          SimpleAggregateFunction(sum, UInt64),
    max_speed          SimpleAggregateFunction(max, UInt8),
    min_mileage        SimpleAggregateFunction(min, Nullable(Float64)),
    max_mileage        SimpleAggregateFunction(max, Nullable(Float64)),
    min_engine_hours   SimpleAggregateFunction(min, Nullable(Float64)),
    max_engine_hours   SimpleAggregateFunction(max, Nullable(Float64)),
    fuel_points        SimpleAggregateFunction(sum, UInt64),
    fuel_sum           SimpleAggregateFunction(sum, Float64),
    first_fuel         AggregateFunction(argMin, Float32, DateTime64(3)),
    last_fuel          AggregateFunction(argMax, Float32, DateTime64(3)),
    first_timestamp    SimpleAggregateFunction(min, DateTime64(3)),
    last_timestamp     SimpleAggregateFunction(max, DateTime64(3))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMM(hour)
ORDER BY (ident, hour)
TTL hour + INTERVAL 730 DAY
SETTINGS ttl_only_drop_parts = 1, non_replicated_deduplication_window = 1000;

CREATE MATERIALIZED VIEW IF NOT EXISTS {{DATABASE}}.mv_telemetry_hourly
TO {{DATABASE}}.telemetry_hourly AS
SELECT
    ident,
    toStartOfHour(timestamp, 'UTC') AS hour,
    count() AS points,
    sum(toUInt64(speed)) AS speed_sum,
    max(speed) AS max_speed,
    min(mileage) AS min_mileage,
    max(mileage) AS max_mileage,
    min(engine_hours) AS min_engine_hours,
    max(engine_hours) AS max_engine_hours,
    countIf(fuel_level > 0) AS fuel_points,
    sumIf(toFloat64(assumeNotNull(fuel_level)), fuel_level > 0) AS fuel_sum,
    argMinStateIf(assumeNotNull(fuel_level), timestamp, fuel_level > 0) AS first_fuel,
    argMaxStateIf(assumeNotNull(fuel_level), timestamp, fuel_level > 0) AS last_fuel,
    min(timestamp) AS first_timestamp,
    max(timestamp) AS last_timestamp
FROM (
    SELECT
        ident,
        timestamp,
        speed,
        mileage,
        fuel_level,
        if(
            mapContains(sensors, 'can.engine.motorhours'),
            sensors['can.engine.motorhours'],
            if(mapContains(sensors, 'engine.motorhours'), sensors['engine.motorhours'], NULL)
        ) AS engine_hours
    FROM {{DATABASE}}.telemetry
)
GROUP BY ident, hour;
