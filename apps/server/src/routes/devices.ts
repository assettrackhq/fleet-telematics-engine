// ABOUTME: Device registration: PUT replaces the device's whole document.

import type { FastifyInstance } from 'fastify';
import { LAYER_SCHEMAS } from 'fleet-telematics-analytics';
import { sensorDefinitionsSchema } from 'fleet-telematics-ingest';
import { z } from 'zod';
import { notFound } from '../errors.js';
import { toDevice } from '../repos/devices.js';
import type { RouteDeps } from './deps.js';
import { parse } from './validate.js';

const layers = z.object(LAYER_SCHEMAS).partial().strict();

/** Checked against the engine's own layer schemas, but kept as the JSON the caller sent. */
const profileSchema = z.record(z.string(), z.json()).superRefine((value, ctx) => {
  const checked = layers.safeParse(value);
  if (checked.success) return;
  for (const issue of checked.error.issues)
    ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
});

const deviceBody = z.object({
  label: z.string().max(200).nullish(),
  sensors: sensorDefinitionsSchema.optional(),
  profile: profileSchema.optional(),
  metadata: z.json().optional(),
});

export const identParams = z.object({ ident: z.string().min(1).max(100) });

export function deviceRoutes(app: FastifyInstance, { repos }: RouteDeps): void {
  app.put('/v1/devices/:ident', async (request) => {
    const { ident } = parse(identParams, request.params);
    const body = parse(deviceBody, request.body ?? {});
    return toDevice(await repos.devices.put(request.tenantId, ident, body));
  });

  app.get('/v1/devices', async (request) => ({
    items: (await repos.devices.list(request.tenantId)).map(toDevice),
  }));

  app.get('/v1/devices/:ident', async (request) => {
    const { ident } = parse(identParams, request.params);
    const device = await repos.devices.get(request.tenantId, ident);
    if (!device) throw notFound('Device');
    return toDevice(device);
  });

  app.delete('/v1/devices/:ident', async (request, reply) => {
    const { ident } = parse(identParams, request.params);
    if (!(await repos.devices.remove(request.tenantId, ident))) throw notFound('Device');
    return reply.code(204).send();
  });
}
