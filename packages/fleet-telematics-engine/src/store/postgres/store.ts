import { fuelBucketKey } from '../fuelBucketKey.js';
import type { TelemetryStore } from '../index.js';
import type { NormalizedMessage } from '../message.js';
import { messageToRow } from '../messageRow.js';
import type { SqlClient, StoreLogger } from '../ports.js';
import { getDeviceActivity } from './deviceActivity.js';
import { queryFuelBucketsPg } from './fuelBuckets.js';
import { insertBatchWithRollup } from './insert.js';
import { getIntervalStatsByIdent } from './intervalStats.js';
import { getMessagesByIdent, getSeriesByIdent } from './messages.js';
import { getLatestPositionByIdent, getLatestPositionsByIdentBulk, getRange } from './positions.js';
import { getStatsByIdent, getStatsByIdentBulk } from './stats.js';
import { getTrackByIdent } from './track.js';

export interface PostgresStoreOptions {
  /** Any driver, behind the one-method port. */
  sql: SqlClient;
  /** Batch inserts are logged at debug; silent without one. */
  logger?: StoreLogger;
}

/**
 * Postgres-backed TelemetryStore — the storage backend that lets a small
 * fleet run without standing up ClickHouse.
 *
 * Implements exactly the same interface as the ClickHouse service and returns
 * the same row shapes, so every route, calculator and report is unaware of
 * which backend is active. Built with `createPostgresTelemetryStore`.
 *
 * Trade-off, stated plainly: Postgres has no columnar compression, no
 * partition-level TTL and no materialised rollups. It is the right choice for
 * modest fleets and short retention; ClickHouse remains the answer at scale.
 */
export function createPostgresTelemetryStore({
  sql: db,
  logger,
}: PostgresStoreOptions): TelemetryStore {
  return {
    async insert(message: NormalizedMessage): Promise<void> {
      await insertBatchWithRollup(db, [message]);
    },

    async insertBatch(messages: NormalizedMessage[]): Promise<void> {
      if (messages.length === 0) return;

      // ON CONFLICT DO NOTHING on the (ident, timestamp) key makes a redelivered
      // webhook batch idempotent, for the rollup as well as the points.
      await insertBatchWithRollup(db, messages);

      logger?.debug({ count: messages.length }, 'Inserted telemetry batch (postgres)');
    },

    messageToRow,
    getDeviceActivity: (days, filter) => getDeviceActivity(db, days, filter),
    getFuelBuckets: (idents, from, to, bucket) => queryFuelBucketsPg(db, idents, from, to, bucket),
    fuelBucketKey: (day, bucket) => fuelBucketKey(day, bucket, false),

    async getLatestPositionByIdent(ident: string) {
      return getLatestPositionByIdent(db, ident);
    },

    async getLatestPositionsByIdentBulk(idents: string[]) {
      return getLatestPositionsByIdentBulk(db, idents);
    },

    async getRange(ident: string, from: Date, to: Date, limit?: number) {
      return getRange(db, ident, from, to, limit);
    },

    async getMessagesByIdent(ident, from, to, query) {
      return getMessagesByIdent(db, ident, from, to, query);
    },

    async getSeriesByIdent(ident, sources, from, to, bucketSeconds) {
      return getSeriesByIdent(db, ident, sources, from, to, bucketSeconds);
    },

    async getIntervalStatsByIdent(windows) {
      return getIntervalStatsByIdent(db, windows);
    },

    async getStatsByIdent(ident: string, from: Date, to: Date) {
      return getStatsByIdent(db, ident, from, to);
    },

    async getStatsByIdentBulk(idents: string[], from: Date, to: Date) {
      return getStatsByIdentBulk(db, idents, from, to);
    },

    async getTrackByIdent(ident: string, from: Date, to: Date, options = {}) {
      return getTrackByIdent(db, ident, from, to, options);
    },
  };
}
