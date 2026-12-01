// ABOUTME: The thresholds a device falls back to when its profile leaves something out.

import type { FastifyInstance } from 'fastify';
import { DEFAULT_PROFILES } from 'fleet-telematics-analytics';

export function profileRoutes(app: FastifyInstance): void {
  app.get('/v1/profile/defaults', async () => DEFAULT_PROFILES);
}
