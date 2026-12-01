// ABOUTME: Wires the error shape, tenant authentication and every route module onto a Fastify instance.

import type { FastifyError, FastifyInstance } from 'fastify';
import { tenantGuard } from './auth.js';
import { errorBody, HttpError } from './errors.js';
import type { RouteDeps } from './routes/deps.js';
import { deviceRoutes } from './routes/devices.js';
import { geofenceRoutes } from './routes/geofences.js';
import { ingestRoutes } from './routes/ingest.js';
import { profileRoutes } from './routes/profile.js';
import { readRoutes } from './routes/read.js';
import { streamRoutes } from './routes/stream.js';
import { tenantRoutes } from './routes/tenants.js';
import { webhookRoutes } from './routes/webhooks.js';

export function registerApp(app: FastifyInstance, deps: RouteDeps): void {
  app.decorateRequest('tenantId', '');

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send(errorBody('not_found', 'No such route'))
  );
  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError)
      return reply.code(error.status).send(errorBody(error.code, error.message));
    const status =
      'statusCode' in error && error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 500) {
      request.log.error({ err: error }, 'Unhandled error');
      return reply.code(500).send(errorBody('internal', 'Internal error'));
    }
    return reply.code(status).send(errorBody('invalid_request', error.message));
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  tenantRoutes(app, deps);
  // Own scope: the JSON parser that keeps raw bodies must not leak into the other routes.
  app.register(async (scope) => ingestRoutes(scope, deps));
  app.register(async (scope) => {
    scope.addHook(
      'preHandler',
      tenantGuard((hash) => deps.repos.tenants.idByKeyHash(hash))
    );
    deviceRoutes(scope, deps);
    geofenceRoutes(scope, deps);
    webhookRoutes(scope, deps);
    readRoutes(scope, deps);
    profileRoutes(scope);
    streamRoutes(scope, deps);
  });
}
