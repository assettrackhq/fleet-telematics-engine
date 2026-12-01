import type { NormalizedMessage } from '../message.js';
import { messageToCamelRow } from '../messageRow.js';
import type { SqlClient } from '../ports.js';
import { run, sql } from './sql.js';

/**
 * The tracker's own engine-hours counter, by the names providers give it. The
 * ClickHouse rollup reads the same two keys.
 */
const ENGINE_HOURS = sql`
  coalesce(
    (sensors->>'can.engine.motorhours')::double precision,
    (sensors->>'engine.motorhours')::double precision
  )
`;

/**
 * Store a batch and fold what it added into `telemetry_hourly`, in one
 * statement.
 *
 * The hourly rows are built from the points the insert actually added
 * (`RETURNING`), so a redelivered batch, which `ON CONFLICT DO NOTHING` drops,
 * adds nothing to the rollup either. The merge is aggregate arithmetic: counts
 * and sums add, extremes take the more extreme, and the first and last fuel
 * reading keep whichever was read earlier or later.
 */
export async function insertBatchWithRollup(
  db: SqlClient,
  messages: NormalizedMessage[]
): Promise<void> {
  const rows = JSON.stringify(messages.map(messageToCamelRow));
  await run(
    db,
    sql`
    WITH batch AS (
      SELECT * FROM jsonb_to_recordset(${rows}::jsonb) AS r(
        "ident" text, "timestamp" timestamptz, "lat" float8, "lon" float8,
        "speed" int, "course" int, "ignition" int, "fuelLevel" float8,
        "mileage" float8, "altitude" float8, "satellites" int, "hdop" float8,
        "gsmSignal" int, "batteryVoltage" float8, "externalVoltage" float8,
        "sensors" jsonb
      )
    ),
    added AS (
      INSERT INTO telemetry (
        ident, "timestamp", lat, lon, speed, course, ignition, fuel_level, mileage,
        altitude, satellites, hdop, gsm_signal, battery_voltage, external_voltage, sensors
      )
      SELECT "ident", "timestamp", "lat", "lon", "speed", "course", "ignition", "fuelLevel",
        "mileage", "altitude", "satellites", "hdop", "gsmSignal", "batteryVoltage",
        "externalVoltage", "sensors"
      FROM batch
      ON CONFLICT (ident, "timestamp") DO NOTHING
      RETURNING ident, "timestamp", speed, mileage, fuel_level, sensors
    ),
    hourly AS (
      SELECT
        ident,
        date_trunc('hour', "timestamp" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS hour,
        count(*) AS points,
        sum(speed) AS speed_sum,
        max(speed) AS max_speed,
        min(mileage) AS min_mileage,
        max(mileage) AS max_mileage,
        min(${ENGINE_HOURS}) AS min_engine_hours,
        max(${ENGINE_HOURS}) AS max_engine_hours,
        count(*) FILTER (WHERE fuel_level > 0) AS fuel_points,
        coalesce(sum(fuel_level) FILTER (WHERE fuel_level > 0), 0) AS fuel_sum,
        (array_agg(fuel_level ORDER BY "timestamp" ASC) FILTER (WHERE fuel_level > 0))[1] AS first_fuel,
        min("timestamp") FILTER (WHERE fuel_level > 0) AS first_fuel_at,
        (array_agg(fuel_level ORDER BY "timestamp" DESC) FILTER (WHERE fuel_level > 0))[1] AS last_fuel,
        max("timestamp") FILTER (WHERE fuel_level > 0) AS last_fuel_at,
        min("timestamp") AS first_timestamp,
        max("timestamp") AS last_timestamp
      FROM added
      GROUP BY ident, 2
    )
    INSERT INTO telemetry_hourly AS t (
      ident, hour, points, speed_sum, max_speed, min_mileage, max_mileage,
      min_engine_hours, max_engine_hours, fuel_points, fuel_sum, first_fuel, first_fuel_at,
      last_fuel, last_fuel_at, first_timestamp, last_timestamp
    )
    SELECT * FROM hourly
    ON CONFLICT (ident, hour) DO UPDATE SET
      points = t.points + EXCLUDED.points,
      speed_sum = t.speed_sum + EXCLUDED.speed_sum,
      max_speed = GREATEST(t.max_speed, EXCLUDED.max_speed),
      min_mileage = LEAST(t.min_mileage, EXCLUDED.min_mileage),
      max_mileage = GREATEST(t.max_mileage, EXCLUDED.max_mileage),
      min_engine_hours = LEAST(t.min_engine_hours, EXCLUDED.min_engine_hours),
      max_engine_hours = GREATEST(t.max_engine_hours, EXCLUDED.max_engine_hours),
      fuel_points = t.fuel_points + EXCLUDED.fuel_points,
      fuel_sum = t.fuel_sum + EXCLUDED.fuel_sum,
      first_fuel = CASE
        WHEN EXCLUDED.first_fuel_at IS NOT NULL
          AND (t.first_fuel_at IS NULL OR EXCLUDED.first_fuel_at < t.first_fuel_at)
        THEN EXCLUDED.first_fuel ELSE t.first_fuel END,
      first_fuel_at = LEAST(t.first_fuel_at, EXCLUDED.first_fuel_at),
      last_fuel = CASE
        WHEN EXCLUDED.last_fuel_at IS NOT NULL
          AND (t.last_fuel_at IS NULL OR EXCLUDED.last_fuel_at > t.last_fuel_at)
        THEN EXCLUDED.last_fuel ELSE t.last_fuel END,
      last_fuel_at = GREATEST(t.last_fuel_at, EXCLUDED.last_fuel_at),
      first_timestamp = LEAST(t.first_timestamp, EXCLUDED.first_timestamp),
      last_timestamp = GREATEST(t.last_timestamp, EXCLUDED.last_timestamp)
  `
  );
}
