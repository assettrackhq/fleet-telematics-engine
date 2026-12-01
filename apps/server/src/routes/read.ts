// ABOUTME: Read side: a device's latest point, track, messages and stats, and the interval and event lists.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../errors.js';
import { storeIdent } from '../identity.js';
import { toDeviceMessage, toDevicePosition, toDeviceStats, toTrackPoint } from '../mapping.js';
import { decodeCursor, resolveRange, timeRangeQuery, toPage } from '../paging.js';
import type { RouteDeps } from './deps.js';
import { identParams } from './devices.js';
import { parse } from './validate.js';

const deviceQuery = timeRangeQuery.omit({ cursor: true, limit: true });
const messagesQuery = timeRangeQuery;
const intervalsQuery = timeRangeQuery.extend({
  ident: z.string().optional(),
  kind: z.string().optional(),
});
const eventsQuery = timeRangeQuery.extend({
  ident: z.string().optional(),
  type: z.string().optional(),
});

export function readRoutes(app: FastifyInstance, { repos, store }: RouteDeps): void {
  async function stored(tenantId: string, params: unknown): Promise<string> {
    const { ident } = parse(identParams, params);
    if (!(await repos.devices.get(tenantId, ident))) throw notFound('Device');
    return storeIdent(tenantId, ident);
  }

  app.get('/v1/devices/:ident/latest', async (request) => {
    const row = await store.getLatestPositionByIdent(
      await stored(request.tenantId, request.params)
    );
    if (!row) throw notFound('Position');
    return toDevicePosition(row);
  });

  app.get('/v1/devices/:ident/track', async (request) => {
    const ident = await stored(request.tenantId, request.params);
    const { from, to } = resolveRange(parse(deviceQuery, request.query));
    return { items: (await store.getTrackByIdent(ident, from, to)).map(toTrackPoint) };
  });

  app.get('/v1/devices/:ident/stats', async (request) => {
    const ident = await stored(request.tenantId, request.params);
    const { from, to } = resolveRange(parse(deviceQuery, request.query));
    return toDeviceStats(await store.getStatsByIdent(ident, from, to));
  });

  app.get('/v1/devices/:ident/messages', async (request) => {
    const ident = await stored(request.tenantId, request.params);
    const query = parse(messagesQuery, request.query);
    const { from, to } = resolveRange(query);
    const cursor = decodeCursor(query.cursor);
    const rows = await store.getMessagesByIdent(ident, from, to, {
      limit: query.limit + 1,
      ...(cursor ? { before: new Date(cursor.t) } : {}),
    });
    return toPage(rows.map(toDeviceMessage), query.limit, (row) => ({ t: row.timestamp }));
  });

  app.get('/v1/intervals', async (request) => {
    const query = parse(intervalsQuery, request.query);
    const { from, to } = resolveRange(query);
    const rows = await repos.intervals.query({
      tenantId: request.tenantId,
      ident: query.ident,
      kind: query.kind,
      from,
      to,
      cursor: decodeCursor(query.cursor),
      limit: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => ({ t: row.begin, id: row.id }));
  });

  app.get('/v1/events', async (request) => {
    const query = parse(eventsQuery, request.query);
    const { from, to } = resolveRange(query);
    const rows = await repos.events.query({
      tenantId: request.tenantId,
      ident: query.ident,
      type: query.type,
      from,
      to,
      cursor: decodeCursor(query.cursor),
      limit: query.limit + 1,
    });
    return toPage(rows, query.limit, (row) => ({ t: row.timestamp, id: row.id }));
  });
}
