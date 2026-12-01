import type { TelemetryRow } from '../../index.js';
import { formatDateTimeUtc, normalizeIdentList, toIsoUtc } from '../../time.js';
import type { ChContext } from '../context.js';

/** ClickHouse hands timestamps back without a zone; see `toIsoUtc`. */
const zoned = <T extends { timestamp: string }>(row: T): T => ({
  ...row,
  timestamp: toIsoUtc(row.timestamp),
});

/**
 * Where each vehicle is now.
 *
 * This runs on every load and every poll of the fleet screen. Asked of
 * `telemetry` it is an expensive question: to find the newest row per ident
 * ClickHouse reads at least one granule per vehicle.
 *
 * `latest_position` holds one row per tracker, versioned by `timestamp`, the
 * time the message describes. A tracker flushing an hour of buffered points
 * would otherwise let the newest arrival win over the newest position.
 *
 * It is read as `argMax(…, timestamp) GROUP BY ident`, never `FINAL`: the table
 * is a ReplacingMergeTree, so until parts merge an ident can have several
 * rows, and `argMax` picks the newest of them without forcing a merge at read
 * time. A column the newest message left out comes back NULL, not the value of
 * an older message.
 *
 * The scan over `telemetry` is the fallback, for a tracker whose points predate
 * the view, and reads at most the last week.
 */

/** Named rather than `*`: ClickHouse is columnar, so unread columns cost nothing. */
const POSITION_COLUMNS = `ident, timestamp, lat, lon, speed, course, ignition,
  fuel_level, mileage, altitude, satellites, hdop, gsm_signal, battery_voltage, external_voltage`;

const fromView = (ctx: ChContext) => `
  SELECT ident, newest AS timestamp, lat, lon, speed, course, ignition, fuel_level, mileage,
         altitude, satellites, hdop, gsm_signal, battery_voltage, external_voltage
  FROM (
    SELECT ident,
           max(timestamp) AS newest,
           argMax(lat, timestamp) AS lat,
           argMax(lon, timestamp) AS lon,
           argMax(speed, timestamp) AS speed,
           argMax(course, timestamp) AS course,
           argMax(ignition, timestamp) AS ignition,
           argMax(fuel_level, timestamp) AS fuel_level,
           argMax(mileage, timestamp) AS mileage,
           argMax(altitude, timestamp) AS altitude,
           argMax(satellites, timestamp) AS satellites,
           argMax(hdop, timestamp) AS hdop,
           argMax(gsm_signal, timestamp) AS gsm_signal,
           argMax(battery_voltage, timestamp) AS battery_voltage,
           argMax(external_voltage, timestamp) AS external_voltage
    FROM ${ctx.latest}
    WHERE ident IN {idents:Array(String)}
    GROUP BY ident
  )
`;

/** How far back the fallback looks: past it a tracker is not live, and the scan would read everything. */
const FALLBACK_DAYS = 7;

const fromTelemetry = (ctx: ChContext) => `
  SELECT ${POSITION_COLUMNS}
  FROM ${ctx.telemetry}
  WHERE ident IN {idents:Array(String)}
    AND timestamp >= now() - INTERVAL ${FALLBACK_DAYS} DAY
  ORDER BY ident, timestamp DESC
  LIMIT 1 BY ident
`;

export async function getLatestPositionsByIdentBulk(
  ctx: ChContext,
  idents: string[]
): Promise<Map<string, TelemetryRow>> {
  const result = new Map<string, TelemetryRow>();
  const cleanIdents = normalizeIdentList(idents);
  if (cleanIdents.length === 0) return result;

  const collect = async (targetIdents: string[], query: string) => {
    const queryResult = await ctx.client.query({
      query,
      query_params: { idents: targetIdents },
      format: 'JSONEachRow',
    });

    const rows = await queryResult.json<TelemetryRow & { ident: string }>();
    for (const row of rows) {
      result.set(row.ident, zoned(row));
    }
  };

  await collect(cleanIdents, fromView(ctx));

  const missing = cleanIdents.filter((ident) => !result.has(ident));
  if (missing.length > 0) {
    await collect(missing, fromTelemetry(ctx));
  }

  return result;
}

/**
 * One vehicle's current position.
 *
 * Delegates to the bulk form rather than running its own `ORDER BY timestamp
 * DESC LIMIT 1` over `telemetry` — which is the expensive scan the block above
 * exists to avoid, and which every vehicle detail page would pay for. The
 * view carries every column the callers of this read.
 */
export async function getLatestPositionByIdent(
  ctx: ChContext,
  ident: string
): Promise<TelemetryRow | null> {
  const positions = await getLatestPositionsByIdentBulk(ctx, [ident]);
  return positions.get(ident) ?? null;
}

/**
 * Every point in a window, once each.
 *
 * `LIMIT 1 BY timestamp`, as `queries/trips.ts` does it: `telemetry` is a
 * ReplacingMergeTree, so a batch redelivered after a failed insert exists twice
 * until its parts merge, and the sort key `(ident, timestamp)` is the identity
 * of a point. The filter pins one ident, so the timestamp alone distinguishes
 * the rows.
 *
 * It matters more here than on a track. The calculator backfill replays this
 * range through the interval engine, and a duplicated point there is a
 * duplicated trip, idle period or fuel event written to Postgres — where
 * nothing collapses it afterwards.
 */
export async function getRange(
  ctx: ChContext,
  ident: string,
  from: Date,
  to: Date,
  limit: number = 10000
): Promise<TelemetryRow[]> {
  const result = await ctx.client.query({
    query: `
      SELECT *
      FROM (
        SELECT *
        FROM ${ctx.telemetry}
        WHERE ident = {ident:String}
          AND timestamp >= {from:DateTime64(3)}
          AND timestamp <= {to:DateTime64(3)}
        ORDER BY timestamp ASC
        LIMIT 1 BY timestamp
      )
      ORDER BY timestamp ASC
      LIMIT {limit:UInt32}
    `,
    query_params: {
      ident,
      from: formatDateTimeUtc(from),
      to: formatDateTimeUtc(to),
      limit,
    },
    format: 'JSONEachRow',
  });

  return (await result.json<TelemetryRow>()).map(zoned);
}
