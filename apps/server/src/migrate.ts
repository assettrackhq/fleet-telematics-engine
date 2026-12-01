// ABOUTME: Applies the plain SQL migrations at startup, each once, in file order, inside a transaction.

import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.js';
import type { Db } from './db.js';

// Resolves from both src/ and dist/: the migrations sit next to either.
const MIGRATIONS = new URL('../migrations/', import.meta.url);

async function applyOnce(db: Db, name: string, sqlText: string): Promise<boolean> {
  return db.begin(async (tx) => {
    const done = await tx`SELECT 1 FROM schema_migrations WHERE name = ${name}`;
    if (done.length > 0) return false;
    await tx.unsafe(sqlText);
    await tx`INSERT INTO schema_migrations (name) VALUES (${name})`;
    return true;
  });
}

/** Statements of the ClickHouse schema, which its client runs one at a time. */
export function clickhouseStatements(file: string, database: string, ttlDays: number): string[] {
  return file
    .replaceAll('{{DATABASE}}', database)
    .replaceAll('{{TTL_DAYS}}', String(ttlDays))
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/** Registry tables, plus the telemetry tables when Postgres is the telemetry backend. */
export async function migrate(db: Db, backend: Config['TELEMETRY_BACKEND']): Promise<string[]> {
  await db`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;

  const files = (await readdir(MIGRATIONS)).filter((file) => file.endsWith('.sql')).sort();
  if (backend === 'postgres') files.push('telemetry/postgres.sql');

  const applied: string[] = [];
  for (const file of files) {
    const text = await readFile(fileURLToPath(new URL(file, MIGRATIONS)), 'utf8');
    if (await applyOnce(db, file, text)) applied.push(file);
  }
  return applied;
}

export async function readClickhouseSchema(): Promise<string> {
  return readFile(fileURLToPath(new URL('telemetry/clickhouse.sql', MIGRATIONS)), 'utf8');
}
