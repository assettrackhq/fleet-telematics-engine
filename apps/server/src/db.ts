// ABOUTME: The Postgres connection, and the one-method adapter the telemetry store runs on.

import type { SqlClient } from 'fleet-telematics-engine';
import postgres from 'postgres';

export type Db = postgres.Sql;

/**
 * The store hands `jsonb_to_recordset($1::jsonb)` a string it has already stringified, and postgres.js
 * would stringify it again into a JSON string. A string parameter is therefore sent as it is;
 * `asJson` is the one place that encodes a value that is itself a string.
 */
const asSent = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

export function connect(url: string): Db {
  return postgres(url, {
    max: 10,
    onnotice: () => {},
    types: {
      json: { to: 114, from: [114, 3802], serialize: asSent, parse: JSON.parse },
      jsonb: { to: 3802, from: [], serialize: asSent, parse: JSON.parse },
    },
  });
}

/** The store's port over postgres.js: positional `$n` parameters, rows back. */
export function sqlClient(db: Db): SqlClient {
  return {
    query: async <T>(text: string, params: unknown[]) =>
      db.unsafe<T[]>(text, params as postgres.ParameterOrJSON<never>[]),
  };
}

/** A JSON parameter; postgres.js would otherwise guess `jsonb` from the value's shape. */
export const asJson = (db: Db, value: unknown) =>
  db.json((typeof value === 'string' ? JSON.stringify(value) : value) as postgres.JSONValue);
