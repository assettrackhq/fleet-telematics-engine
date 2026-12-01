import type { MessageCondition, SeriesBucket, SeriesColumn, SeriesSource } from './index.js';

/**
 * What the two series queries share: the column whitelist and the reading of
 * their result rows.
 *
 * Both backends interpolate a column name into SQL, where a parameter cannot
 * stand in for an identifier. The type already limits what a caller can pass;
 * this set is the check that still holds when a value arrives through a cast.
 */
const SERIES_COLUMNS: ReadonlySet<string> = new Set<SeriesColumn>([
  'lat',
  'lon',
  'speed',
  'course',
  'ignition',
  'fuel_level',
  'mileage',
  'altitude',
  'satellites',
  'hdop',
  'gsm_signal',
  'battery_voltage',
  'external_voltage',
]);

export function seriesColumn(column: SeriesColumn): string {
  if (!SERIES_COLUMNS.has(column)) throw new Error(`Not a telemetry column: ${column}`);
  return column;
}

/** Postgres hands back `bigint` and `numeric` as BigInt or text; ClickHouse quotes UInt64. */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Rows aliased `bucket`, `avg_<i>`, `min_<i>`, `max_<i>` and `n_<i>`, one set
 * per source in order, into buckets.
 *
 * `n_<i>` is the number of readings behind the figures. A bucket where a key
 * was never reported aggregates to 0 on ClickHouse and to NULL on Postgres;
 * dropping it on the count makes both say the same thing, which is nothing.
 */
export function toBuckets(
  rows: Record<string, unknown>[],
  sources: SeriesSource[],
  zone: (timestamp: string) => string
): SeriesBucket[] {
  return rows.map((row) => {
    const values: SeriesBucket['values'] = {};
    sources.forEach((source, index) => {
      const count = toNumber(row[`n_${index}`]) ?? 0;
      const avg = toNumber(row[`avg_${index}`]);
      const min = toNumber(row[`min_${index}`]);
      const max = toNumber(row[`max_${index}`]);
      if (count === 0 || avg === null || min === null || max === null) return;
      values[source.key] = { avg, min, max };
    });
    return { timestamp: zone(String(row.bucket)), values };
  });
}

const COMPARISONS: Record<MessageCondition['op'], string> = {
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  eq: '=',
};

/** The SQL operator for a filter condition, which is text spliced into a query: whitelisted. */
export function sqlComparison(op: MessageCondition['op']): string {
  const sql = COMPARISONS[op];
  if (!sql) throw new Error(`Not a comparison: ${op}`);
  return sql;
}
