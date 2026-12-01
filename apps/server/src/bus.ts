// ABOUTME: Fan-out of live messages to the SSE connections of a tenant, inside this process.

import { EventEmitter } from 'node:events';
import type { StreamMessage } from 'fleet-telematics-sdk';

// note: in-process only, so SSE sees what the instance that took the write saw; with several instances
// behind a load balancer put LISTEN/NOTIFY or Redis pub/sub behind publish() and subscribe().
export class TenantBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  publish(tenantId: string, message: StreamMessage): void {
    this.emitter.emit(tenantId, message);
  }

  /** Returns the function that unsubscribes. */
  subscribe(tenantId: string, listener: (message: StreamMessage) => void): () => void {
    this.emitter.on(tenantId, listener);
    return () => this.emitter.off(tenantId, listener);
  }
}
