// ABOUTME: Devices: a tracker's identity, sensor mapping and analysis profile inside one tenant.

import type { Device, DeviceInput, Json } from 'fleet-telematics-sdk';
import { asJson, type Db } from '../db.js';

export interface DeviceRow {
  id: string;
  tenant_id: string;
  ident: string;
  label: string | null;
  sensors: Record<string, Json>;
  profile: Record<string, Json>;
  metadata: Json;
  created_at: Date;
  updated_at: Date;
}

export const toDevice = (row: DeviceRow): Device => ({
  id: row.id,
  ident: row.ident,
  label: row.label,
  sensors: row.sensors,
  profile: row.profile,
  metadata: row.metadata,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export function devicesRepo(db: Db) {
  return {
    /** PUT replaces the whole document: whatever the body leaves out goes back to its default. */
    async put(tenantId: string, ident: string, input: DeviceInput): Promise<DeviceRow> {
      const [row] = await db<DeviceRow[]>`
        INSERT INTO devices (tenant_id, ident, label, sensors, profile, metadata)
        VALUES (${tenantId}, ${ident}, ${input.label ?? null}, ${asJson(db, input.sensors ?? {})},
                ${asJson(db, input.profile ?? {})}, ${input.metadata == null ? null : asJson(db, input.metadata)})
        ON CONFLICT (tenant_id, ident) DO UPDATE SET label = EXCLUDED.label,
          sensors = EXCLUDED.sensors, profile = EXCLUDED.profile, metadata = EXCLUDED.metadata,
          updated_at = now()
        RETURNING *`;
      if (!row) throw new Error('Device upsert returned no row');
      return row;
    },

    list: (tenantId: string) =>
      db<DeviceRow[]>`SELECT * FROM devices WHERE tenant_id = ${tenantId} ORDER BY ident`,

    async get(tenantId: string, ident: string): Promise<DeviceRow | null> {
      const [row] = await db<DeviceRow[]>`
        SELECT * FROM devices WHERE tenant_id = ${tenantId} AND ident = ${ident}`;
      return row ?? null;
    },

    async remove(tenantId: string, ident: string): Promise<boolean> {
      const rows = await db`
        DELETE FROM devices WHERE tenant_id = ${tenantId} AND ident = ${ident} RETURNING id`;
      return rows.length > 0;
    },

    async byIdents(tenantId: string, idents: string[]): Promise<DeviceRow[]> {
      if (idents.length === 0) return [];
      return db<DeviceRow[]>`
        SELECT * FROM devices WHERE tenant_id = ${tenantId} AND ident IN ${db(idents)}`;
    },

    async byIds(ids: string[]): Promise<DeviceRow[]> {
      if (ids.length === 0) return [];
      return db<DeviceRow[]>`SELECT * FROM devices WHERE id IN ${db(ids)}`;
    },

    all: () => db<DeviceRow[]>`SELECT * FROM devices`,
  };
}

export type DevicesRepo = ReturnType<typeof devicesRepo>;
