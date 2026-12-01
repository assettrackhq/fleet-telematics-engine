import {
  type IntervalStats,
  MAX_GAP_SECONDS,
  type StatWindow,
  toIntervalStats,
} from '../../intervalStats.js';
import { chunks, type StatDialect, windowBranch } from '../../statReading.js';
import { formatDateTimeUtc } from '../../time.js';
import type { ChContext } from '../context.js';

/**
 * Sensor statistics over many windows (#265): one query per batch of
 * windows, a union branch per window. Each branch filters on
 * `(ident, timestamp)`, the table's sort key, so it reads only the granules
 * of its own unit and period however many units the batch spans.
 */
function dialect(params: Record<string, string | number>): StatDialect {
  const bind = (value: string, type: string) => {
    const name = `p${Object.keys(params).length}`;
    params[name] = value;
    return `{${name}:${type}}`;
  };
  return {
    text: (value) => bind(value, 'String'),
    instant: (value) => bind(formatDateTimeUtc(value), 'DateTime64(3)'),
    column: (column) => `toNullable(toFloat64(${column}))`,
    // A key a message lacks reads 0 from a Map; `mapContains` makes it absent.
    mapNumber: (key) => `if(mapContains(sensors, ${key}), sensors[${key}], NULL)`,
    bitOn: (raw, bit) => `bitTest(toInt64(trunc(${raw})), ${bit})`,
    float: (value) => `toNullable(toFloat64(${value}))`,
    // Until its parts merge, a redelivered batch is in the table twice.
    tail: 'LIMIT 1 BY timestamp',
  };
}

async function batch(ctx: ChContext, windows: StatWindow[]) {
  const params: Record<string, string | number> = {};
  const d = dialect(params);
  const branches = windows.map((window, index) => windowBranch(window, index, d));
  params.gap = MAX_GAP_SECONDS;

  // Each window aggregates on its own: its rows sort for the step functions
  // alone, and the branches of the union run on parallel threads. One sort
  // over the whole batch was the slow half of the query.
  const aggregated = branches.map(
    (branch) => `
      SELECT any(k) AS k,
        count() AS n,
        argMin(v, ts) AS initial,
        argMax(v, ts) AS final,
        min(v) AS min_v,
        max(v) AS max_v,
        avg(v) AS avg_v,
        sumIf(v - pv, rn > 1 AND v >= pv) AS delta,
        sumIf(dt, rn > 1 AND pv != 0 AND dt > 0 AND dt <= {gap:Float64}) AS on_s
      FROM (
        SELECT k, ts, v,
          row_number() OVER w AS rn,
          lagInFrame(v) OVER w AS pv,
          (toUnixTimestamp64Milli(ts) - toUnixTimestamp64Milli(lagInFrame(ts) OVER w)) / 1000 AS dt
        FROM (${branch})
        WHERE v IS NOT NULL
        WINDOW w AS (ORDER BY ts ASC ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)
      )
      HAVING n > 0`
  );

  const result = await ctx.client.query({
    query: aggregated.join('\n      UNION ALL'),
    query_params: params,
    format: 'JSONEachRow',
  });

  return result.json<Record<string, unknown>>();
}

export async function getIntervalStatsByIdent(
  ctx: ChContext,
  windows: StatWindow[]
): Promise<Map<string, IntervalStats>> {
  const out = new Map<string, IntervalStats>();
  for (const part of chunks(windows)) {
    for (const [key, stats] of toIntervalStats(await batch(ctx, part))) out.set(key, stats);
  }
  return out;
}
