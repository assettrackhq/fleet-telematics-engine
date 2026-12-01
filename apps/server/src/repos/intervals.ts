// ABOUTME: Closed intervals (trips, idle, speeding...), written idempotently and read newest first.

import type { IntervalRecord } from 'fleet-telematics-analytics';
import type { Interval, Json } from 'fleet-telematics-sdk';
import { asJson, type Db } from '../db.js';
import type { Cursor } from '../paging.js';

interface IntervalRow {
  id: string;
  ident: string;
  type: string;
  severity: Interval['severity'];
  begin_at: Date;
  end_at: Date;
  partition_key: string | null;
  metrics: Record<string, Json>;
}

const toInterval = (row: IntervalRow): Interval => ({
  id: row.id,
  ident: row.ident,
  kind: row.type,
  severity: row.severity,
  begin: row.begin_at.toISOString(),
  end: row.end_at.toISOString(),
  partition: row.partition_key,
  metrics: row.metrics,
});

export interface IntervalFilter {
  tenantId: string;
  ident?: string | undefined;
  kind?: string | undefined;
  from: Date;
  to: Date;
  cursor: Cursor | null;
  limit: number;
}

export function intervalsRepo(db: Db) {
  return {
    /** Returns only what was new: a record the engine writes twice is stored, and announced, once. */
    async insertMany(
      records: IntervalRecord[],
      identOf: (deviceId: string) => string
    ): Promise<Interval[]> {
      if (records.length === 0) return [];
      const rows = records.map((r) => ({
        tenant_id: r.tenantId,
        device_id: r.deviceId,
        type: r.type,
        severity: r.severity,
        calculator_version: r.calculatorVersion ?? null,
        begin_at: r.begin,
        end_at: r.end,
        partition_key: r.partition ?? null,
        metrics: asJson(db, r.metrics),
      }));
      const inserted = await db<(IntervalRow & { device_id: string })[]>`
        INSERT INTO intervals ${db(rows)}
        ON CONFLICT (device_id, type, COALESCE(partition_key, ''), begin_at) DO NOTHING
        RETURNING id, device_id, type, severity, begin_at, end_at, partition_key, metrics`;
      return inserted.map((row) => toInterval({ ...row, ident: identOf(row.device_id) }));
    },

    async query(filter: IntervalFilter): Promise<Interval[]> {
      const { tenantId, ident, kind, from, to, cursor, limit } = filter;
      const rows = await db<IntervalRow[]>`
        SELECT i.id, d.ident, i.type, i.severity, i.begin_at, i.end_at, i.partition_key, i.metrics
        FROM intervals i JOIN devices d ON d.id = i.device_id
        WHERE i.tenant_id = ${tenantId} AND i.begin_at >= ${from} AND i.begin_at <= ${to}
          ${ident ? db`AND d.ident = ${ident}` : db``}
          ${kind ? db`AND i.type = ${kind}` : db``}
          ${cursor ? db`AND (i.begin_at, i.id) < (${new Date(cursor.t)}, ${cursor.id ?? null}::uuid)` : db``}
        ORDER BY i.begin_at DESC, i.id DESC
        LIMIT ${limit + 1}`;
      return rows.map(toInterval);
    },

    async removeOverlapping(deviceId: string, from: Date, to: Date): Promise<number> {
      const rows = await db`
        DELETE FROM intervals WHERE device_id = ${deviceId} AND begin_at <= ${to} AND end_at >= ${from}
        RETURNING id`;
      return rows.length;
    },
  };
}

export type IntervalsRepo = ReturnType<typeof intervalsRepo>;
