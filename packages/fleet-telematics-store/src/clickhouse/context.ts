import type { ClickHouseClient } from '@clickhouse/client';

/** The client plus the names of the tables it reads, qualified when a database is given. */
export interface ChContext {
  client: ClickHouseClient;
  telemetry: string;
  hourly: string;
  latest: string;
}

/** Spliced into SQL, where a parameter cannot stand in for an identifier: checked, not trusted. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function createContext(client: ClickHouseClient, database?: string): ChContext {
  if (database !== undefined && !IDENTIFIER.test(database)) {
    throw new Error(`Not a ClickHouse database name: ${database}`);
  }
  const named = (table: string) => (database ? `${database}.${table}` : table);
  return {
    client,
    telemetry: named('telemetry'),
    hourly: named('telemetry_hourly'),
    latest: named('latest_position'),
  };
}
