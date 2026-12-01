// ABOUTME: Geofences, as circles or GeoJSON polygons.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../errors.js';
import type { RouteDeps } from './deps.js';
import { parse } from './validate.js';

const ring = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(4);

const body = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('circle'),
    name: z.string().max(200).optional(),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    radiusM: z.number().positive(),
  }),
  z.object({
    type: z.literal('polygon'),
    name: z.string().max(200).optional(),
    geometry: z.object({ type: z.literal('Polygon'), coordinates: z.array(ring).min(1) }),
  }),
]);

const params = z.object({ id: z.string().min(1).max(100) });

export function geofenceRoutes(app: FastifyInstance, { repos }: RouteDeps): void {
  app.put('/v1/geofences/:id', async (request) => {
    const { id } = parse(params, request.params);
    return repos.geofences.put(request.tenantId, id, parse(body, request.body));
  });

  app.get('/v1/geofences', async (request) => ({
    items: await repos.geofences.list(request.tenantId),
  }));

  app.delete('/v1/geofences/:id', async (request, reply) => {
    const { id } = parse(params, request.params);
    if (!(await repos.geofences.remove(request.tenantId, id))) throw notFound('Geofence');
    return reply.code(204).send();
  });
}
