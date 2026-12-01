// ABOUTME: What happens once a fact is stored: a live message for streams and a delivery for each subscribed webhook.

import type { EngineEvent, Interval } from 'fleet-telematics-sdk';
import type { TenantBus } from './bus.js';
import type { Repos } from './repos/index.js';

export function createFanout(repos: Repos, bus: TenantBus) {
  return {
    async intervals(tenantId: string, intervals: Interval[]): Promise<void> {
      for (const data of intervals) {
        bus.publish(tenantId, { event: 'interval', data });
        await repos.webhooks.enqueue(tenantId, data.kind, { type: 'interval', data });
      }
    },

    async events(tenantId: string, events: EngineEvent[]): Promise<void> {
      for (const data of events) {
        bus.publish(tenantId, { event: 'event', data });
        await repos.webhooks.enqueue(tenantId, data.type, { type: 'event', data });
      }
    },
  };
}

export type Fanout = ReturnType<typeof createFanout>;
