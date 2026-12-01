// ABOUTME: Remembers the first answer to an Idempotency-Key so a retried batch is a no-op.

import { asJson, type Db } from '../db.js';

export function idempotencyRepo(db: Db) {
  return {
    async find<T>(tenantId: string, key: string): Promise<T | null> {
      const [row] = await db<{ response: T }[]>`
        SELECT response FROM idempotency_keys WHERE tenant_id = ${tenantId} AND key = ${key}`;
      return row?.response ?? null;
    },

    /** False when another request stored the key first; the caller then answers with that one. */
    async store(tenantId: string, key: string, response: unknown): Promise<boolean> {
      const rows = await db`
        INSERT INTO idempotency_keys (tenant_id, key, response)
        VALUES (${tenantId}, ${key}, ${asJson(db, response)})
        ON CONFLICT DO NOTHING RETURNING key`;
      return rows.length > 0;
    },

    async purgeOlderThan(days: number): Promise<void> {
      await db`DELETE FROM idempotency_keys WHERE created_at < now() - make_interval(days => ${days})`;
    },
  };
}
