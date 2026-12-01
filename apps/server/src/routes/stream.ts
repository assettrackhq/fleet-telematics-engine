// ABOUTME: GET /v1/stream: Server-Sent Events for one tenant, fed by the in-process bus.

import type { FastifyInstance } from 'fastify';
import type { RouteDeps } from './deps.js';

export function streamRoutes(app: FastifyInstance, { bus, config }: RouteDeps): void {
  app.get('/v1/stream', async (request, reply) => {
    reply.hijack();
    const out = reply.raw;
    out.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    out.write(': connected\n\n');

    const unsubscribe = bus.subscribe(request.tenantId, (message) => {
      out.write(`event: ${message.event}\ndata: ${JSON.stringify(message.data)}\n\n`);
    });
    const keepalive = setInterval(
      () => out.write(': keepalive\n\n'),
      config.STREAM_KEEPALIVE_SECONDS * 1000
    );

    request.raw.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });
}
