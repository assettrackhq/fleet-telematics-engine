-- PostgreSQL schema for the fleet-telematics-engine telemetry store: the state after every migration.
--
-- Unquoted and unqualified, so it lands in the connection's search_path. Run it
-- once; it is not idempotent.
--
-- `telemetry` is partitioned by time and holds nothing until a partition covers
-- the points. The DEFAULT partition below takes whatever no other one does; add
-- range partitions (and drop old ones, for retention) as the data volume asks:
--   CREATE TABLE telemetry_2026_12 PARTITION OF telemetry
--     FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
--
-- `sensors` is the open half of a message: every numeric parameter that no typed
-- column holds, by the provider's own name.

CREATE TABLE telemetry (
    ident            TEXT NOT NULL,
    "timestamp"      TIMESTAMPTZ(3) NOT NULL,
    lat              DOUBLE PRECISION NOT NULL,
    lon              DOUBLE PRECISION NOT NULL,
    speed            INTEGER NOT NULL,
    course           INTEGER NOT NULL,
    ignition         INTEGER NOT NULL,
    fuel_level       DOUBLE PRECISION,
    mileage          DOUBLE PRECISION,
    altitude         DOUBLE PRECISION,
    satellites       INTEGER,
    hdop             DOUBLE PRECISION,
    gsm_signal       INTEGER,
    battery_voltage  DOUBLE PRECISION,
    external_voltage DOUBLE PRECISION,
    sensors          JSONB,

    CONSTRAINT telemetry_pkey PRIMARY KEY (ident, "timestamp")
) PARTITION BY RANGE ("timestamp");

CREATE TABLE telemetry_default PARTITION OF telemetry DEFAULT;

CREATE INDEX telemetry_timestamp_idx ON telemetry USING BRIN ("timestamp");

-- Hourly rollup: what `getStatsByIdentBulk` and `getFuelBuckets` read.
CREATE TABLE telemetry_hourly (
    ident            TEXT NOT NULL,
    hour             TIMESTAMPTZ(3) NOT NULL,
    points           BIGINT NOT NULL,
    speed_sum        BIGINT NOT NULL,
    max_speed        INTEGER NOT NULL,
    min_mileage      DOUBLE PRECISION,
    max_mileage      DOUBLE PRECISION,
    min_engine_hours DOUBLE PRECISION,
    max_engine_hours DOUBLE PRECISION,
    fuel_points      BIGINT NOT NULL,
    fuel_sum         DOUBLE PRECISION NOT NULL,
    first_fuel       DOUBLE PRECISION,
    first_fuel_at    TIMESTAMPTZ(3),
    last_fuel        DOUBLE PRECISION,
    last_fuel_at     TIMESTAMPTZ(3),
    first_timestamp  TIMESTAMPTZ(3) NOT NULL,
    last_timestamp   TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT telemetry_hourly_pkey PRIMARY KEY (ident, hour)
);

CREATE INDEX telemetry_hourly_hour_idx ON telemetry_hourly USING BRIN (hour);
