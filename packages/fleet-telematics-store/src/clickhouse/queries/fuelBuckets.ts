import type { FuelIdentBucket } from '../../index.js';
import { formatDateTimeUtc, normalizeIdentList } from '../../time.js';
import type { ChContext } from '../context.js';

/**
 * Each device's fuel readings per day or week, from `telemetry_hourly`.
 *
 * A bucket is the sum of its hours, so it is as precise as the rollup: an hour
 * is read whole, and a bucket that holds no fuel reading is left out. The litres
 * burnt come from `fuelConsumed`, with the refuel events the store does not have.
 */
export async function queryFuelBuckets(
  ctx: ChContext,
  idents: string[],
  from: Date,
  to: Date,
  bucket: 'day' | 'week'
): Promise<FuelIdentBucket[]> {
  const cleanIdents = normalizeIdentList(idents);
  if (cleanIdents.length === 0) return [];

  const bucketExpr = bucket === 'week' ? 'toStartOfWeek(hour)' : "toDate(hour, 'UTC')";
  const result = await ctx.client.query({
    query: `
      SELECT
        ident,
        bucket,
        toFloat64(fuel_first) AS first_fuel,
        toFloat64(fuel_last) AS last_fuel,
        ifNull(odometer_max - odometer_min, 0) AS distance,
        fuel_total / fuel_n AS avg_fuel,
        toUInt32(fuel_n) AS fuel_points
      FROM (
        SELECT
          ident,
          toString(${bucketExpr}) AS bucket,
          argMinMerge(first_fuel) AS fuel_first,
          argMaxMerge(last_fuel) AS fuel_last,
          max(max_mileage) AS odometer_max,
          min(min_mileage) AS odometer_min,
          sum(fuel_sum) AS fuel_total,
          sum(fuel_points) AS fuel_n
        FROM ${ctx.hourly}
        WHERE ident IN {idents:Array(String)}
          AND hour >= toStartOfHour({from:DateTime64(3)}, 'UTC')
          AND hour <= {to:DateTime64(3)}
        GROUP BY ident, bucket
        HAVING fuel_n > 0
      )
      ORDER BY ident, bucket ASC
    `,
    query_params: {
      idents: cleanIdents,
      from: formatDateTimeUtc(from),
      to: formatDateTimeUtc(to),
    },
    format: 'JSONEachRow',
  });

  return result.json<FuelIdentBucket>();
}
