import { createHash } from 'node:crypto';
import type { ClickHouseClient } from '@clickhouse/client';
import { fuelBucketKey } from '../fuelBucketKey.js';
import type { NormalizedMessage } from '../message.js';
import { messageToRow } from '../messageRow.js';
import type { StoreLogger } from '../ports.js';
import type { TelemetryStore } from '../store.js';
import { type ChContext, createContext } from './context.js';
import { getDeviceActivity } from './queries/deviceActivity.js';
import { getStatsByIdent, getStatsByIdentBulk } from './queries/fuel.js';
import { queryFuelBuckets } from './queries/fuelBuckets.js';
import { getIntervalStatsByIdent } from './queries/intervalStats.js';
import { getMessagesByIdent, getSeriesByIdent } from './queries/messages.js';
import {
  getLatestPositionByIdent,
  getLatestPositionsByIdentBulk,
  getRange,
} from './queries/telemetry.js';
import { getTrackByIdent } from './queries/trips.js';

/**
 * One insert, named by its content. A provider that times out and redelivers the
 * same batch sends the same rows, so the same token, and the table drops the
 * second copy at insert time (`non_replicated_deduplication_window`) instead of
 * storing it twice until a merge. Two different batches never share a token.
 */
async function insertRows(ctx: ChContext, rows: Record<string, unknown>[]) {
  const token = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  await ctx.client.insert({
    table: ctx.telemetry,
    values: rows,
    format: 'JSONEachRow',
    clickhouse_settings: {
      // Synchronous, unlike the client default. ClickHouse 24.8 (the image every
      // compose file runs) refuses async inserts together with view
      // deduplication, so every telemetry batch failed. Batching is the stream
      // worker's job here; the async buffer had nothing to coalesce.
      async_insert: 0,
      insert_deduplication_token: token,
      // Without this a retried batch is dropped from `telemetry` but still
      // reaches the views, and the hourly rollup counts it twice.
      deduplicate_blocks_in_dependent_materialized_views: 1,
    },
  });
}

export interface ClickhouseStoreOptions {
  client: ClickHouseClient;
  /** Qualifies the table names; the client's own default database when omitted. */
  database?: string;
  logger?: StoreLogger;
}

export function createClickhouseTelemetryStore({
  client,
  database,
  logger,
}: ClickhouseStoreOptions): TelemetryStore {
  const ctx = createContext(client, database);
  return {
    async insert(message: NormalizedMessage): Promise<void> {
      await insertRows(ctx, [messageToRow(message)]);
    },

    async insertBatch(messages: NormalizedMessage[]): Promise<void> {
      if (messages.length === 0) return;

      const rows = messages.map((m) => messageToRow(m));
      await insertRows(ctx, rows);

      logger?.debug({ count: messages.length }, 'Inserted telemetry batch');
    },

    messageToRow,
    getDeviceActivity: (days, filter) => getDeviceActivity(ctx, days, filter),
    getFuelBuckets: (idents, from, to, bucket) => queryFuelBuckets(ctx, idents, from, to, bucket),
    fuelBucketKey: (day, bucket) => fuelBucketKey(day, bucket, true),

    async getLatestPositionByIdent(ident: string) {
      return getLatestPositionByIdent(ctx, ident);
    },

    async getLatestPositionsByIdentBulk(idents: string[]) {
      return getLatestPositionsByIdentBulk(ctx, idents);
    },

    async getRange(ident: string, from: Date, to: Date, limit?: number) {
      return getRange(ctx, ident, from, to, limit);
    },

    async getMessagesByIdent(ident, from, to, query) {
      return getMessagesByIdent(ctx, ident, from, to, query);
    },

    async getSeriesByIdent(ident, sources, from, to, bucketSeconds) {
      return getSeriesByIdent(ctx, ident, sources, from, to, bucketSeconds);
    },

    async getIntervalStatsByIdent(windows) {
      return getIntervalStatsByIdent(ctx, windows);
    },

    async getStatsByIdent(ident: string, from: Date, to: Date) {
      return getStatsByIdent(ctx, ident, from, to);
    },

    async getStatsByIdentBulk(idents: string[], from: Date, to: Date) {
      return getStatsByIdentBulk(ctx, idents, from, to);
    },

    async getTrackByIdent(ident: string, from: Date, to: Date, options = {}) {
      return getTrackByIdent(ctx, ident, from, to, options);
    },
  };
}
