import type { TelemetryStats } from '../index.js';
import type { SqlClient } from '../ports.js';
import { normalizeIdentList } from '../time.js';
import { coerceRow } from './shared.js';
import { join, run, sql } from './sql.js';

/** The start of the hour a window opens in; the rollup is read in whole hours. */
export function windowStart(from: Date): Date {
  return new Date(Math.floor(from.getTime() / 3_600_000) * 3_600_000);
}

/**
 * What a window adds up to, per device, read from `telemetry_hourly` and never
 * from raw points. Hour-grained like the ClickHouse store: an hour is in the
 * window when any part of it is. Litres burnt are left to the caller, who has
 * the refuel events (`fuelConsumed`).
 */
export async function getStatsByIdentBulk(
  db: SqlClient,
  idents: string[],
  from: Date,
  to: Date
): Promise<Map<string, TelemetryStats>> {
  const result = new Map<string, TelemetryStats>();
  const clean = normalizeIdentList(idents);
  if (clean.length === 0) return result;

  const rows = await run<TelemetryStats & { ident: string }>(
    db,
    sql`
    SELECT
      ident,
      sum(points)::bigint AS points,
      max(max_speed) AS max_speed,
      sum(speed_sum)::float8 / nullif(sum(points), 0) AS avg_speed,
      coalesce(max(max_mileage) - min(min_mileage), 0) AS distance,
      max(max_engine_hours) - min(min_engine_hours) AS engine_hours,
      to_char(min(first_timestamp) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') AS first_timestamp,
      to_char(max(last_timestamp) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') AS last_timestamp,
      coalesce((array_agg(first_fuel ORDER BY first_fuel_at ASC)
        FILTER (WHERE first_fuel_at IS NOT NULL))[1], 0) AS first_fuel,
      coalesce((array_agg(last_fuel ORDER BY last_fuel_at DESC)
        FILTER (WHERE last_fuel_at IS NOT NULL))[1], 0) AS last_fuel,
      coalesce(sum(fuel_sum) / nullif(sum(fuel_points), 0), 0) AS avg_fuel,
      sum(fuel_points)::bigint AS fuel_points
    FROM telemetry_hourly
    WHERE ident IN (${join(clean)})
      AND hour >= ${windowStart(from)} AND hour <= ${to}
    GROUP BY ident
  `
  );

  for (const row of rows) {
    const stats = coerceRow(row);
    // A max/min over no counter is NULL, and coercion would make it 0.
    result.set(row.ident, {
      ...stats,
      engine_hours: row.engine_hours == null ? null : Number(row.engine_hours),
    });
  }
  return result;
}

export async function getStatsByIdent(
  db: SqlClient,
  ident: string,
  from: Date,
  to: Date
): Promise<TelemetryStats | null> {
  return (await getStatsByIdentBulk(db, [ident], from, to)).get(ident) ?? null;
}
