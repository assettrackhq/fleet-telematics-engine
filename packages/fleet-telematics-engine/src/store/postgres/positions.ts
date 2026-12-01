import type { TelemetryRow } from '../index.js';
import type { SqlClient } from '../ports.js';
import { normalizeIdentList } from '../time.js';
import { coerceRow, ROW_COLUMNS } from './shared.js';
import { join, run, sql } from './sql.js';

/** Latest point for one device. */
export async function getLatestPositionByIdent(
  db: SqlClient,
  ident: string
): Promise<TelemetryRow | null> {
  const rows = await run<TelemetryRow>(
    db,
    sql`
    SELECT ${ROW_COLUMNS}
    FROM telemetry
    WHERE ident = ${ident}
    ORDER BY timestamp DESC
    LIMIT 1
  `
  );
  return rows[0] ? coerceRow(rows[0]) : null;
}

/**
 * Latest point per device, one query for the whole set.
 *
 * ClickHouse expresses this as `LIMIT 1 BY ident`; the Postgres equivalent is
 * `DISTINCT ON (ident)` with a matching leading ORDER BY, which the
 * (ident, timestamp DESC) index serves directly.
 */
export async function getLatestPositionsByIdentBulk(
  db: SqlClient,
  idents: string[]
): Promise<Map<string, TelemetryRow>> {
  const result = new Map<string, TelemetryRow>();
  const clean = normalizeIdentList(idents);
  if (clean.length === 0) return result;

  const rows = await run<TelemetryRow>(
    db,
    sql`
    SELECT DISTINCT ON (ident) ${ROW_COLUMNS}
    FROM telemetry
    WHERE ident IN (${join(clean)})
    ORDER BY ident, timestamp DESC
  `
  );

  for (const row of rows) result.set(row.ident, coerceRow(row));
  return result;
}

/** All points for one device in a time range, oldest first. */
export async function getRange(
  db: SqlClient,
  ident: string,
  from: Date,
  to: Date,
  limit: number = 10000
): Promise<TelemetryRow[]> {
  const rows = await run<TelemetryRow>(
    db,
    sql`
    SELECT ${ROW_COLUMNS}
    FROM telemetry
    WHERE ident = ${ident}
      AND timestamp >= ${from}
      AND timestamp <= ${to}
    ORDER BY timestamp ASC
    LIMIT ${limit}
  `
  );
  return rows.map(coerceRow);
}
