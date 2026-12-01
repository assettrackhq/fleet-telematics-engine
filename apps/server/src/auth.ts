// ABOUTME: Bearer authentication: the admin token for tenant management, a tenant key for everything else.

import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { timingSafeEqualUtf8 } from 'fleet-telematics-ingest';
import { HttpError } from './errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    tenantId: string;
  }
}

/** Keys are stored as this digest; the key itself is shown once, at creation. */
export const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');

export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

export function adminGuard(adminToken: string) {
  return async (request: FastifyRequest) => {
    const token = bearerToken(request.headers.authorization);
    if (!token || !timingSafeEqualUtf8(token, adminToken)) {
      throw new HttpError(401, 'unauthorized', 'A valid admin token is required');
    }
  };
}

export function tenantGuard(findByKeyHash: (hash: string) => Promise<string | null>) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const token = bearerToken(request.headers.authorization);
    const tenantId = token ? await findByKeyHash(hashKey(token)) : null;
    if (!tenantId) throw new HttpError(401, 'unauthorized', 'A valid tenant key is required');
    request.tenantId = tenantId;
  };
}
