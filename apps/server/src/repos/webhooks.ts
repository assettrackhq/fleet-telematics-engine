// ABOUTME: Webhook subscriptions and the delivery outbox the dispatcher drains.

import type { Webhook, WebhookInput, WebhookPayload } from 'fleet-telematics-sdk';
import { asJson, type Db } from '../db.js';

interface WebhookRow {
  id: string;
  url: string;
  secret: string;
  kinds: string[] | null;
  created_at: Date;
}

export interface DueDelivery {
  id: string;
  tenant_id: string;
  attempts: number;
  created_at: Date;
  payload: WebhookPayload;
  url: string;
  secret: string;
}

const toWebhook = (row: WebhookRow): Webhook => ({
  id: row.id,
  url: row.url,
  kinds: row.kinds,
  createdAt: row.created_at.toISOString(),
});

export function webhooksRepo(db: Db) {
  return {
    async put(tenantId: string, id: string, input: WebhookInput): Promise<Webhook> {
      const [row] = await db<WebhookRow[]>`
        INSERT INTO webhooks (tenant_id, id, url, secret, kinds)
        VALUES (${tenantId}, ${id}, ${input.url}, ${input.secret}, ${input.kinds ?? null})
        ON CONFLICT (tenant_id, id) DO UPDATE SET url = EXCLUDED.url, secret = EXCLUDED.secret, kinds = EXCLUDED.kinds
        RETURNING id, url, secret, kinds, created_at`;
      if (!row) throw new Error('Webhook upsert returned no row');
      return toWebhook(row);
    },

    async list(tenantId: string): Promise<Webhook[]> {
      const rows = await db<WebhookRow[]>`
        SELECT id, url, secret, kinds, created_at FROM webhooks WHERE tenant_id = ${tenantId} ORDER BY id`;
      return rows.map(toWebhook);
    },

    async remove(tenantId: string, id: string): Promise<boolean> {
      const rows =
        await db`DELETE FROM webhooks WHERE tenant_id = ${tenantId} AND id = ${id} RETURNING id`;
      return rows.length > 0;
    },

    /** One outbox row for each subscription of the tenant that wants this kind. */
    async enqueue(tenantId: string, kind: string, payload: WebhookPayload): Promise<number> {
      const rows = await db`
        INSERT INTO webhook_deliveries (tenant_id, webhook_id, payload)
        SELECT tenant_id, id, ${asJson(db, payload)} FROM webhooks
        WHERE tenant_id = ${tenantId} AND (kinds IS NULL OR ${kind} = ANY(kinds))
        RETURNING id`;
      return rows.length;
    },

    /** Claims due rows; SKIP LOCKED lets two instances share a queue without double delivery. */
    async claimDue(limit: number, leaseSeconds: number): Promise<DueDelivery[]> {
      return db<DueDelivery[]>`
        WITH due AS (
          SELECT id FROM webhook_deliveries
          WHERE delivered_at IS NULL AND failed_at IS NULL AND next_attempt_at <= now()
          ORDER BY next_attempt_at LIMIT ${limit} FOR UPDATE SKIP LOCKED
        ), leased AS (
          UPDATE webhook_deliveries w SET next_attempt_at = now() + make_interval(secs => ${leaseSeconds})
          FROM due WHERE w.id = due.id
          RETURNING w.id, w.tenant_id, w.webhook_id, w.attempts, w.created_at, w.payload
        )
        SELECT l.id, l.tenant_id, l.attempts, l.created_at, l.payload, h.url, h.secret
        FROM leased l JOIN webhooks h ON h.tenant_id = l.tenant_id AND h.id = l.webhook_id`;
    },

    async markDelivered(id: string): Promise<void> {
      await db`UPDATE webhook_deliveries SET delivered_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = ${id}`;
    },

    async markFailed(id: string, error: string, retryAt: Date | null): Promise<void> {
      await db`
        UPDATE webhook_deliveries SET attempts = attempts + 1, last_error = ${error},
          next_attempt_at = COALESCE(${retryAt}, next_attempt_at),
          failed_at = CASE WHEN ${retryAt}::timestamptz IS NULL THEN now() END
        WHERE id = ${id}`;
    },
  };
}

export type WebhooksRepo = ReturnType<typeof webhooksRepo>;
