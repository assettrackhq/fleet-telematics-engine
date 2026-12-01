import type { FuelIdentBucket } from '../index.js';
import type { SqlClient } from '../ports.js';
import { normalizeIdentList } from '../time.js';
import { coerceRow } from './shared.js';
import { join, raw, run, sql } from './sql.js';
import { windowStart } from './stats.js';

/**
 * Each device's fuel readings per day or week, from `telemetry_hourly`, as the
 * ClickHouse store reads its own: a bucket is the sum of its hours, and one with
 * no fuel reading is left out. Litres burnt are `fuelConsumed`'s job.
 *
 * NOTE: ClickHouse `toStartOfWeek` starts weeks on Sunday, Postgres
 * `date_trunc('week', …)` on Monday. Weekly buckets can therefore land on a
 * different day between backends; daily buckets are identical.
 */
export async function queryFuelBucketsPg(
  db: SqlClient,
  idents: string[],
  from: Date,
  to: Date,
  bucket: 'day' | 'week'
): Promise<FuelIdentBucket[]> {
  const clean = normalizeIdentList(idents);
  if (clean.length === 0) return [];

  const unit = raw(bucket === 'week' ? "'week'" : "'day'");
  const rows = await run<FuelIdentBucket>(
    db,
    sql`
    SELECT
      ident,
      to_char(date_trunc(${unit}, hour AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS bucket,
      (array_agg(first_fuel ORDER BY first_fuel_at ASC) FILTER (WHERE first_fuel_at IS NOT NULL))[1] AS first_fuel,
      (array_agg(last_fuel ORDER BY last_fuel_at DESC) FILTER (WHERE last_fuel_at IS NOT NULL))[1] AS last_fuel,
      coalesce(max(max_mileage) - min(min_mileage), 0) AS distance,
      sum(fuel_sum) / sum(fuel_points) AS avg_fuel,
      sum(fuel_points)::bigint AS fuel_points
    FROM telemetry_hourly
    WHERE ident IN (${join(clean)})
      AND hour >= ${windowStart(from)} AND hour <= ${to}
    GROUP BY ident, bucket
    HAVING sum(fuel_points) > 0
    ORDER BY ident, bucket ASC
  `
  );

  return rows.map((row) => ({ ...coerceRow(row), bucket: row.bucket }));
}
