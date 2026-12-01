// ABOUTME: Picks the telemetry backend: the same Postgres as the registry, or ClickHouse for volume.

import { createClient } from '@clickhouse/client';
import type { TelemetryStore } from 'fleet-telematics-engine';
import { createClickhouseTelemetryStore } from 'fleet-telematics-engine/clickhouse';
import { createPostgresTelemetryStore } from 'fleet-telematics-engine/postgres';
import type { Config } from './config.js';
import { type Db, sqlClient } from './db.js';
import { clickhouseStatements, readClickhouseSchema } from './migrate.js';

export interface Telemetry {
  store: TelemetryStore;
  close(): Promise<void>;
}

export async function createTelemetry(config: Config, db: Db): Promise<Telemetry> {
  if (config.TELEMETRY_BACKEND === 'postgres') {
    return { store: createPostgresTelemetryStore({ sql: sqlClient(db) }), close: async () => {} };
  }
  const client = createClient({
    url: config.CLICKHOUSE_URL,
    username: config.CLICKHOUSE_USERNAME,
    password: config.CLICKHOUSE_PASSWORD,
  });
  const schema = await readClickhouseSchema();
  for (const query of clickhouseStatements(
    schema,
    config.CLICKHOUSE_DATABASE,
    config.CLICKHOUSE_TTL_DAYS
  )) {
    await client.command({ query });
  }
  return {
    store: createClickhouseTelemetryStore({ client, database: config.CLICKHOUSE_DATABASE }),
    close: () => client.close(),
  };
}
