// ABOUTME: createEngineClient: one typed method per endpoint of the engine's HTTP API v1.

import { createRequester, type EngineClientOptions } from './http.js';
import { paginate } from './paging.js';
import { streamMessages } from './sse.js';
import type {
  CreatedTenant,
  Device,
  DeviceInput,
  DeviceMessage,
  DevicePosition,
  DeviceStats,
  EngineEvent,
  EventsQuery,
  Geofence,
  GeofenceInput,
  IngestResult,
  Interval,
  IntervalsQuery,
  Json,
  MessagesQuery,
  Page,
  Position,
  StreamMessage,
  Tenant,
  TimeRange,
  TrackPoint,
  Webhook,
  WebhookInput,
} from './types.js';

const enc = encodeURIComponent;

export function createEngineClient(options: EngineClientOptions) {
  const http = createRequester(options);
  const get = <T>(path: string, query?: object) => http.json<T>('GET', path, { query });
  const put = <T>(path: string, body: unknown) => http.json<T>('PUT', path, { body });
  const del = (path: string) => http.json<void>('DELETE', path);
  const messages = (ident: string, query: MessagesQuery = {}) =>
    get<Page<DeviceMessage>>(`/v1/devices/${enc(ident)}/messages`, query);
  const intervals = (query: IntervalsQuery = {}) => get<Page<Interval>>('/v1/intervals', query);
  const events = (query: EventsQuery = {}) => get<Page<EngineEvent>>('/v1/events', query);

  return {
    /** Admin token required. The key and ingest secret are in the answer to `createTenant`. */
    createTenant: (name: string) =>
      http.json<CreatedTenant>('POST', '/v1/tenants', { body: { name } }),
    listTenants: () => get<{ items: Tenant[] }>('/v1/tenants'),
    deleteTenant: (id: string) => del(`/v1/tenants/${enc(id)}`),

    putDevice: (ident: string, input: DeviceInput = {}) =>
      put<Device>(`/v1/devices/${enc(ident)}`, input),
    listDevices: () => get<{ items: Device[] }>('/v1/devices'),
    getDevice: (ident: string) => get<Device>(`/v1/devices/${enc(ident)}`),
    deleteDevice: (ident: string) => del(`/v1/devices/${enc(ident)}`),

    putGeofence: (id: string, input: GeofenceInput) =>
      put<Geofence>(`/v1/geofences/${enc(id)}`, input),
    listGeofences: () => get<{ items: Geofence[] }>('/v1/geofences'),
    deleteGeofence: (id: string) => del(`/v1/geofences/${enc(id)}`),

    /** `idempotencyKey` makes a retried batch a no-op that answers like the first call. */
    sendPositions: (positions: Position[], opts: { idempotencyKey?: string } = {}) =>
      http.json<IngestResult>('POST', '/v1/positions', {
        body: { positions },
        headers: opts.idempotencyKey ? { 'idempotency-key': opts.idempotencyKey } : undefined,
      }),

    latestPosition: (ident: string) => get<DevicePosition>(`/v1/devices/${enc(ident)}/latest`),
    track: (ident: string, range: TimeRange = {}) =>
      get<{ items: TrackPoint[] }>(`/v1/devices/${enc(ident)}/track`, range),
    stats: (ident: string, range: TimeRange = {}) =>
      get<DeviceStats>(`/v1/devices/${enc(ident)}/stats`, range),
    messages,
    intervals,
    events,
    /** Every message, page after page, newest first. */
    iterateMessages: (ident: string, query: MessagesQuery = {}) =>
      paginate((cursor) => messages(ident, { ...query, cursor }), query.cursor),
    iterateIntervals: (query: IntervalsQuery = {}) =>
      paginate((cursor) => intervals({ ...query, cursor }), query.cursor),
    iterateEvents: (query: EventsQuery = {}) =>
      paginate((cursor) => events({ ...query, cursor }), query.cursor),

    putWebhook: (id: string, input: WebhookInput) => put<Webhook>(`/v1/webhooks/${enc(id)}`, input),
    listWebhooks: () => get<{ items: Webhook[] }>('/v1/webhooks'),
    deleteWebhook: (id: string) => del(`/v1/webhooks/${enc(id)}`),
    profileDefaults: () => get<Record<string, Json>>('/v1/profile/defaults'),

    /** Server-Sent Events of the tenant's devices; abort with `signal` to stop. */
    async *stream(
      opts: { signal?: AbortSignal } = {}
    ): AsyncGenerator<StreamMessage, void, undefined> {
      const response = await http.raw('GET', '/v1/stream', {
        headers: { accept: 'text/event-stream' },
        signal: opts.signal,
      });
      if (!response.body) return;
      yield* streamMessages(response.body);
    },
  };
}

export type EngineClient = ReturnType<typeof createEngineClient>;
