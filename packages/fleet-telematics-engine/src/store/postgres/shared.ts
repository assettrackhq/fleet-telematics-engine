import { sql } from './sql.js';

/**
 * Shared SQL fragments for the Postgres telemetry backend.
 *
 * Every query mirrors its ClickHouse counterpart in clickhouse/queries
 * and MUST return the same column names and value types, because both backends
 * satisfy one TelemetryStore interface and callers cannot tell them apart.
 */

/**
 * ClickHouse serialises DateTime64(3) as `2026-01-06 00:00:00.000`. The row
 * types declare `timestamp: string`, and callers parse that shape, so Postgres
 * has to hand back the same text rather than a Date.
 */
const TS_TEXT = sql`to_char(timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS')`;

/** Every telemetry column, in the order the ClickHouse `SELECT *` returns them. */
export const ROW_COLUMNS = sql`
  ident,
  ${TS_TEXT} AS timestamp,
  lat, lon, speed, course, ignition,
  fuel_level, mileage, altitude, satellites, hdop,
  gsm_signal, battery_voltage, external_voltage
`;

/**
 * Postgres `numeric` and `bigint` arrive as strings or BigInt through the raw
 * query driver; the row interfaces promise numbers. Coerce defensively so a
 * caller never does arithmetic on a string.
 */
function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  // A numeric column (`avg`) comes back as a Decimal, which prints as its value.
  if (value !== null && typeof value === 'object') {
    const parsed = Number(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Coerce every numeric field of a raw row, leaving `ident`/`timestamp` as text.
 * Generic over the row interface (which has no index signature), so the cast
 * to a plain record happens here rather than at every call site.
 */
export function coerceRow<T extends object>(row: T): T {
  const out: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const [key, value] of Object.entries(out)) {
    if (key === 'ident' || key === 'timestamp' || value === null) continue;
    if (key.endsWith('_timestamp')) continue;
    out[key] = toNumber(value);
  }
  return out as T;
}
