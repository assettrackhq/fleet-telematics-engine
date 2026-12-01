// ABOUTME: Drains the delivery outbox: signs, posts, and reschedules with exponential backoff until 24 hours have passed.

import type { DueDelivery, WebhooksRepo } from '../repos/webhooks.js';
import { signBody } from './signature.js';

const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;
const BASE_DELAY_SECONDS = 15;
const MAX_DELAY_SECONDS = 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;
const BATCH = 25;

/** 15 s, 30 s, 1 min ... capped at an hour. `attempts` counts the tries already made. */
export const backoffSeconds = (attempts: number): number =>
  Math.min(BASE_DELAY_SECONDS * 2 ** Math.max(0, attempts - 1), MAX_DELAY_SECONDS);

export interface DispatcherOptions {
  repo: WebhooksRepo;
  log: { warn(context: object, message: string): void };
  fetch?: typeof fetch;
  now?: () => number;
}

export function createDispatcher({
  repo,
  log,
  fetch: send = fetch,
  now = Date.now,
}: DispatcherOptions) {
  async function attempt(delivery: DueDelivery): Promise<void> {
    const body = JSON.stringify(delivery.payload);
    try {
      const response = await send(delivery.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'fleet-engine-delivery': delivery.id,
          'fleet-engine-signature': signBody(delivery.secret, body),
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) return await repo.markDelivered(delivery.id);
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const expired = now() - delivery.created_at.getTime() >= GIVE_UP_AFTER_MS;
      const retryAt = expired
        ? null
        : new Date(now() + backoffSeconds(delivery.attempts + 1) * 1000);
      log.warn(
        { delivery: delivery.id, url: delivery.url, error: message, gaveUp: expired },
        'Webhook delivery failed'
      );
      await repo.markFailed(delivery.id, message, retryAt);
    }
  }

  return {
    /** One poll; resolves with how many deliveries it tried. */
    async tick(): Promise<number> {
      const due = await repo.claimDue(BATCH, REQUEST_TIMEOUT_MS / 1000 + 20);
      await Promise.all(due.map(attempt));
      return due.length;
    },
  };
}

export type Dispatcher = ReturnType<typeof createDispatcher>;
