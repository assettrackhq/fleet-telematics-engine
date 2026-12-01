import {
  type IntervalStats,
  MAX_GAP_SECONDS,
  type StatWindow,
  toIntervalStats,
} from '../intervalStats.js';
import type { SqlClient } from '../ports.js';
import { chunks, type StatDialect, windowBranch } from '../statReading.js';

/**
 * Sensor statistics over many windows, mirroring
 * `clickhouse/queries/intervalStats.ts`: one statement per batch of windows,
 * a union branch per window, each reading only its own `(ident, timestamp)`
 * range off the primary key.
 *
 * Positional parameters assembled by hand, because the statement is
 * assembled from a list whose length is only known here; every text and
 * instant is a parameter, and the numbers spliced in are checked finite.
 */
function dialect(values: unknown[]): StatDialect {
  const bind = (value: unknown, cast: string) => {
    values.push(value);
    return `$${values.length}::${cast}`;
  };
  return {
    text: (value) => bind(value, 'text'),
    instant: (value) => bind(value, 'timestamptz'),
    column: (column) => `${column}::float8`,
    mapNumber: (key) =>
      `CASE WHEN jsonb_typeof(sensors -> ${key}) = 'number' THEN (sensors ->> ${key})::float8 END`,
    bitOn: (raw, bit) => `((trunc(${raw})::bigint >> ${bit}) & 1) = 1`,
    float: (value) => `(${value})::float8`,
    // (ident, timestamp) is the primary key, so a window cannot hold a row
    // twice. The fence keeps the planner from inlining the raw reading into
    // every place the value expression names it, which parsed the JSONB map
    // four times a row and doubled the time of a month-long window.
    tail: 'OFFSET 0',
  };
}

async function batch(db: SqlClient, windows: StatWindow[]) {
  const values: unknown[] = [];
  const d = dialect(values);
  const branches = windows.map((window, index) => windowBranch(window, index, d));
  values.push(MAX_GAP_SECONDS);
  const gap = `$${values.length}::float8`;

  // Each window on its own, as on ClickHouse: its rows arrive off the
  // (ident, timestamp) index already in time order, so the window functions
  // need no sort, and a step never crosses from one window into another.
  // The state a message holds carries forward until the next one. First and
  // last are the least and greatest (time, value) pair: no second sort.
  const text = branches
    .map(
      (branch) => `
    SELECT max(k) AS k,
      count(*) AS n,
      (min(ARRAY[epoch, v]))[2] AS initial,
      (max(ARRAY[epoch, v]))[2] AS final,
      min(v) AS min_v,
      max(v) AS max_v,
      avg(v) AS avg_v,
      coalesce(sum(v - pv) FILTER (WHERE pv IS NOT NULL AND v >= pv), 0) AS delta,
      coalesce(sum(dt) FILTER (WHERE pv <> 0 AND dt > 0 AND dt <= ${gap}), 0) AS on_s
    FROM (
      SELECT k, ts, v,
        lag(v) OVER w AS pv,
        extract(epoch FROM ts - lag(ts) OVER w)::float8 AS dt,
        extract(epoch FROM ts)::float8 AS epoch
      FROM (${branch}) AS readings
      WHERE v IS NOT NULL
      WINDOW w AS (ORDER BY ts)
    ) AS steps
    HAVING count(*) > 0`
    )
    .join('\n    UNION ALL');

  return db.query<Record<string, unknown>>(text, values);
}

export async function getIntervalStatsByIdent(
  db: SqlClient,
  windows: StatWindow[]
): Promise<Map<string, IntervalStats>> {
  const out = new Map<string, IntervalStats>();
  for (const part of chunks(windows)) {
    for (const [key, stats] of toIntervalStats(await batch(db, part))) out.set(key, stats);
  }
  return out;
}
