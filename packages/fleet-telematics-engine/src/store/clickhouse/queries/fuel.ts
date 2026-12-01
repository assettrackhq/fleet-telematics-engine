import type { TelemetryStats } from '../../index.js';
import { formatDateTimeUtc, normalizeIdentList, toIsoUtc } from '../../time.js';
import type { ChContext } from '../context.js';

/** The window a stats row covers, zoned on the way out; see `toIsoUtc`. */
const spanned = <T extends { first_timestamp: string; last_timestamp: string }>(row: T): T => ({
  ...row,
  first_timestamp: toIsoUtc(row.first_timestamp),
  last_timestamp: toIsoUtc(row.last_timestamp),
});

/**
 * What a window adds up to, per device, read from `telemetry_hourly` and never
 * from raw points.
 *
 * Hour-grained: an hour is in the window when any part of it is, so both edges
 * round out to whole hours. A day in an organisation's time zone is a sum of
 * hours; only offsets that are not whole hours (India, Nepal) land inside one.
 *
 * Litres burnt are not computed here. They need the refuel events, which this
 * store does not have; the caller adds them (`fuelConsumed`).
 */
export async function getStatsByIdentBulk(
  ctx: ChContext,
  idents: string[],
  from: Date,
  to: Date
): Promise<Map<string, TelemetryStats>> {
  const result = new Map<string, TelemetryStats>();
  const cleanIdents = normalizeIdentList(idents);
  if (cleanIdents.length === 0) return result;

  const queryResult = await ctx.client.query({
    query: `
      SELECT
        ident,
        toUInt32(n) AS points,
        toFloat64(fastest) AS max_speed,
        if(n = 0, 0, speed_total / n) AS avg_speed,
        ifNull(odometer_max - odometer_min, 0) AS distance,
        engine_max - engine_min AS engine_hours,
        opened AS first_timestamp,
        closed AS last_timestamp,
        toFloat64(fuel_first) AS first_fuel,
        toFloat64(fuel_last) AS last_fuel,
        if(fuel_n = 0, 0, fuel_total / fuel_n) AS avg_fuel,
        toUInt32(fuel_n) AS fuel_points
      FROM (
        SELECT
          ident,
          sum(points) AS n,
          sum(speed_sum) AS speed_total,
          max(max_speed) AS fastest,
          max(max_mileage) AS odometer_max,
          min(min_mileage) AS odometer_min,
          max(max_engine_hours) AS engine_max,
          min(min_engine_hours) AS engine_min,
          min(first_timestamp) AS opened,
          max(last_timestamp) AS closed,
          argMinMerge(first_fuel) AS fuel_first,
          argMaxMerge(last_fuel) AS fuel_last,
          sum(fuel_sum) AS fuel_total,
          sum(fuel_points) AS fuel_n
        FROM ${ctx.hourly}
        WHERE ident IN {idents:Array(String)}
          AND hour >= toStartOfHour({from:DateTime64(3)}, 'UTC')
          AND hour <= {to:DateTime64(3)}
        GROUP BY ident
      )
    `,
    query_params: {
      idents: cleanIdents,
      from: formatDateTimeUtc(from),
      to: formatDateTimeUtc(to),
    },
    format: 'JSONEachRow',
  });

  const rows = await queryResult.json<TelemetryStats & { ident: string }>();
  for (const row of rows) result.set(row.ident, spanned(row));
  return result;
}

export async function getStatsByIdent(
  ctx: ChContext,
  ident: string,
  from: Date,
  to: Date
): Promise<TelemetryStats | null> {
  return (await getStatsByIdentBulk(ctx, [ident], from, to)).get(ident) ?? null;
}
