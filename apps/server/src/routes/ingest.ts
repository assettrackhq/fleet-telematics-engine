// ABOUTME: Ingest: positions from the engine's own API, and provider webhooks (flespi, traccar, generic) per tenant.

import type { FastifyInstance } from 'fastify';
import {
  FlespiProvider,
  GenericHttpProvider,
  getProvider,
  registerProvider,
  TraccarProvider,
} from 'fleet-telematics-ingest';
import type { IngestResult } from 'fleet-telematics-sdk';
import { z } from 'zod';
import { tenantGuard } from '../auth.js';
import { badRequest, HttpError, notFound } from '../errors.js';
import { positionToMessage } from '../mapping.js';
import type { IngestInput } from '../pipeline.js';
import type { RouteDeps } from './deps.js';
import { parse } from './validate.js';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
  }
}

const MAX_POSITIONS = 5000;

const position = z.object({
  ident: z.string().min(1).max(100),
  occurredAt: z.iso.datetime({ offset: true }),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).optional(),
  headingDeg: z.number().min(0).max(360).optional(),
  altitudeM: z.number().optional(),
  satellites: z.number().int().min(0).optional(),
  valid: z.boolean().optional(),
  ignition: z.boolean().optional(),
  odometerKm: z.number().min(0).optional(),
  params: z.record(z.string(), z.json()).optional(),
});
const positionsBody = z.object({ positions: z.array(position).min(1).max(MAX_POSITIONS) });
const providerParams = z.object({ tenantId: z.uuid(), provider: z.string() });

// Credentials come from each tenant's stored ingest secret, never from the process environment.
const noEnv = { allowUnauthenticatedIngest: false, allowIpBypass: false };

function registerProviders(): void {
  registerProvider(new FlespiProvider(() => noEnv));
  registerProvider(new TraccarProvider(() => noEnv));
  registerProvider(new GenericHttpProvider(() => noEnv));
}

export function ingestRoutes(app: FastifyInstance, { repos, pipeline }: RouteDeps): void {
  registerProviders();

  // Providers sign the exact bytes sent, so the raw text is kept beside the parsed body.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    request.rawBody = typeof body === 'string' ? body : body.toString('utf8');
    if (!request.rawBody.trim()) return done(null, undefined);
    try {
      done(null, JSON.parse(request.rawBody));
    } catch {
      done(new HttpError(400, 'invalid_request', 'Body is not valid JSON'), undefined);
    }
  });

  app.post(
    '/v1/positions',
    { preHandler: tenantGuard((hash) => repos.tenants.idByKeyHash(hash)) },
    async (request) => {
      const { positions } = parse(positionsBody, request.body);
      const key = request.headers['idempotency-key'];
      if (typeof key === 'string' && key) {
        const first = await repos.idempotency.find<IngestResult>(request.tenantId, key);
        if (first) return first;
      }
      const result = await pipeline.ingest(
        request.tenantId,
        positions.map((p) => ({ ident: p.ident, message: positionToMessage(p) }))
      );
      if (typeof key === 'string' && key)
        await repos.idempotency.store(request.tenantId, key, result);
      return result;
    }
  );

  app.post('/v1/ingest/:tenantId/:provider', async (request, reply) => {
    const { tenantId, provider: id } = parse(providerParams, request.params);
    const provider = getProvider(id);
    const secret = await repos.tenants.ingestSecret(tenantId);
    if (!provider || !secret) throw notFound('Ingest endpoint');

    const denied = provider.verifyAuth(
      {
        headers: request.headers,
        ip: request.ip,
        query: request.query,
        ...(request.rawBody ? { rawBody: request.rawBody } : {}),
      },
      secret
    );
    if (denied) return reply.code(denied.code).send(denied.body);

    const raws = provider.parsePayload(request.body);
    if (!raws) throw badRequest(`Payload is not a ${provider.name} message batch`);
    const inputs: IngestInput[] = [];
    for (const raw of raws) {
      const key = provider.extractDeviceKey(raw);
      const ident = key.ident ?? key.providerDeviceId;
      const message = ident ? provider.normalize(raw, {}) : null;
      if (ident && message) inputs.push({ ident, message });
    }
    return pipeline.ingest(tenantId, inputs);
  });
}
