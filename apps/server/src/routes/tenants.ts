// ABOUTME: Tenant management, behind the admin token.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminGuard } from '../auth.js';
import { notFound } from '../errors.js';
import type { RouteDeps } from './deps.js';
import { parse } from './validate.js';

const createBody = z.object({ name: z.string().trim().min(1).max(200) });
const idParams = z.object({ id: z.uuid() });

export function tenantRoutes(app: FastifyInstance, { config, repos }: RouteDeps): void {
  const preHandler = adminGuard(config.ENGINE_ADMIN_TOKEN);

  app.post('/v1/tenants', { preHandler }, async (request, reply) => {
    const { name } = parse(createBody, request.body);
    return reply.code(201).send(await repos.tenants.create(name));
  });

  app.get('/v1/tenants', { preHandler }, async () => ({ items: await repos.tenants.list() }));

  app.delete('/v1/tenants/:id', { preHandler }, async (request, reply) => {
    const { id } = parse(idParams, request.params);
    if (!(await repos.tenants.remove(id))) throw notFound('Tenant');
    return reply.code(204).send();
  });
}
