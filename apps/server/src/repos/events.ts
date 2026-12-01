// ABOUTME: Events from the calculators (harsh braking, refuel, trip end), written once per device, type and time.

import type { EngineEvent, Json } from 'fleet-telematics-sdk';
import { asJson, type Db } from '../db.js';
import type { Cursor } from '../paging.js';

interface EventRow {
  id: string;
  device_id?: string;
  ident: string;
  type: string;
  occurred_at: Date;
  end_at: Date | null;
  lat: number | null;
  lon: number | null;
  data: Record<string, Json>;
}

const toEvent = (row: EventRow): EngineEvent => ({
  id: row.id,
  ident: row.ident,
  type: row.type,
  timestamp: row.occurred_at.toISOString(),
  endTimestamp: row.end_at?.toISOString() ?? null,
  lat: row.lat,
  lon: row.lon,
  data: row.data,
});

export interface NewEvent {
  tenantId: string;
  deviceId: string;
  type: string;
  occurredAt: Date;
  endAt?: Date | undefined;
  lat?: number | undefined;
  lon?: number | undefined;
  data: Record<string, unknown>;
}

export interface EventFilter {
  tenantId: string;
  ident?: string | undefined;
  type?: string | undefined;
  from: Date;
  to: Date;
  cursor: Cursor | null;
  limit: number;
}

export function eventsRepo(db: Db) {
  return {
    async insertMany(
      events: NewEvent[],
      identOf: (deviceId: string) => string
    ): Promise<EngineEvent[]> {
      if (events.length === 0) return [];
      const rows = events.map((e) => ({
        tenant_id: e.tenantId,
        device_id: e.deviceId,
        type: e.type,
        occurred_at: e.occurredAt,
        end_at: e.endAt ?? null,
        lat: e.lat ?? null,
        lon: e.lon ?? null,
        data: asJson(db, e.data),
      }));
      const inserted = await db<EventRow[]>`
        INSERT INTO events ${db(rows)}
        ON CONFLICT (device_id, type, occurred_at) DO NOTHING
        RETURNING id, device_id, type, occurred_at, end_at, lat, lon, data`;
      return inserted.map((row) => toEvent({ ...row, ident: identOf(row.device_id ?? '') }));
    },

    async query(filter: EventFilter): Promise<EngineEvent[]> {
      const { tenantId, ident, type, from, to, cursor, limit } = filter;
      const rows = await db<EventRow[]>`
        SELECT e.id, d.ident, e.type, e.occurred_at, e.end_at, e.lat, e.lon, e.data
        FROM events e JOIN devices d ON d.id = e.device_id
        WHERE e.tenant_id = ${tenantId} AND e.occurred_at >= ${from} AND e.occurred_at <= ${to}
          ${ident ? db`AND d.ident = ${ident}` : db``}
          ${type ? db`AND e.type = ${type}` : db``}
          ${cursor ? db`AND (e.occurred_at, e.id) < (${new Date(cursor.t)}, ${cursor.id ?? null}::uuid)` : db``}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ${limit + 1}`;
      return rows.map(toEvent);
    },
  };
}

export type EventsRepo = ReturnType<typeof eventsRepo>;
