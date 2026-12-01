// ABOUTME: Outgoing webhook subscriptions.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../errors.js';
import type { RouteDeps } from './deps.js';
import { parse } from './validate.js';

const body = z.object({
  url: z.url({ protocol: /^https?$/ }),
  secret: z.string().min(8).max(200),
  kinds: z.array(z.string().min(1)).optional(),
});
const params = z.object({ id: z.string().min(1).max(100) });

export function webhookRoutes(app: FastifyInstance, { repos }: RouteDeps): void {
  app.put('/v1/webhooks/:id', async (request) => {
    const { id } = parse(params, request.params);
    return repos.webhooks.put(request.tenantId, id, parse(body, request.body));
  });

  app.get('/v1/webhooks', async (request) => ({
    items: await repos.webhooks.list(request.tenantId),
  }));

  app.delete('/v1/webhooks/:id', async (request, reply) => {
    const { id } = parse(params, request.params);
    if (!(await repos.webhooks.remove(request.tenantId, id))) throw notFound('Webhook');
    return reply.code(204).send();
  });
}
