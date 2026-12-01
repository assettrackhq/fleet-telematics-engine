import type { TrackOptions, TrackPoint } from '../../index.js';
import { formatDateTimeUtc, toIsoUtc } from '../../time.js';
import type { ChContext } from '../context.js';

/**
 * One row per point, whatever the table holds.
 *
 * `telemetry` is a ReplacingMergeTree, so a point redelivered after a failed
 * insert exists twice until the parts holding it are merged. On a track that is
 * visible: the same coordinate drawn twice, and the sampling below counting it
 * twice when it decides which points to keep.
 *
 * `LIMIT 1 BY` rather than `FINAL`: the sort key `(ident, timestamp)` *is* the
 * identity of a point, so keeping one row per key gives the answer FINAL would
 * give without asking ClickHouse for a merge-time pass over the parts. The
 * filter pins a single ident, so the timestamp alone distinguishes the rows.
 */
const dedupedPoints = (ctx: ChContext, filterClause: string) => `
    SELECT timestamp, lat, lon, speed, course, ignition
    FROM ${ctx.telemetry}
    WHERE ${filterClause}
      AND timestamp >= {from:DateTime64(3)}
      AND timestamp <= {to:DateTime64(3)}
      AND (lat != 0 OR lon != 0)
    ORDER BY timestamp ASC
    LIMIT 1 BY timestamp`;

interface TrackQueryResult {
  query: string;
  params: { sampleRate?: number; effectiveLimit: number };
}

function buildTrackQuery(
  ctx: ChContext,
  filterClause: string,
  rangeHours: number,
  sampling: boolean,
  effectiveLimit: number
): TrackQueryResult {
  if (sampling && rangeHours > 24) {
    const sampleRate = Math.max(1, Math.ceil(rangeHours / 24));
    return {
      query: `
        SELECT timestamp, lat, lon, speed, course, ignition
        FROM (
          SELECT
            timestamp, lat, lon, speed, course, ignition,
            row_number() OVER (ORDER BY timestamp ASC) as rn
          FROM (
            ${dedupedPoints(ctx, filterClause)}
          )
        )
        WHERE rn % {sampleRate:UInt32} = 1
        ORDER BY timestamp ASC
        LIMIT {effectiveLimit:UInt32}
      `,
      params: { sampleRate, effectiveLimit },
    };
  }

  return {
    query: `
      SELECT timestamp, lat, lon, speed, course, ignition
      FROM (
        ${dedupedPoints(ctx, filterClause)}
      )
      ORDER BY timestamp ASC
      LIMIT {effectiveLimit:UInt32}
    `,
    params: { effectiveLimit },
  };
}

export async function getTrackByIdent(
  ctx: ChContext,
  ident: string,
  from: Date,
  to: Date,
  options: TrackOptions = {}
): Promise<TrackPoint[]> {
  const { limit = 5000, sampling = true } = options;
  const effectiveLimit = Math.min(limit, 50000);
  const rangeHours = Math.max(0, (to.getTime() - from.getTime()) / (1000 * 60 * 60));
  const { query, params } = buildTrackQuery(
    ctx,
    'ident = {ident:String}',
    rangeHours,
    sampling,
    effectiveLimit
  );

  const result = await ctx.client.query({
    query,
    query_params: {
      ident,
      from: formatDateTimeUtc(from),
      to: formatDateTimeUtc(to),
      ...params,
    },
    format: 'JSONEachRow',
  });

  // Zoned on the way out: an unzoned string is read as local time by the
  // client drawing the track. See `toIsoUtc`.
  return (await result.json<TrackPoint>()).map((point) => ({
    ...point,
    timestamp: toIsoUtc(point.timestamp),
  }));
}
