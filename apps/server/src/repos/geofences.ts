// ABOUTME: Geofences: circles and polygons a tenant's devices are checked against.

import type { EngineGeofenceShape } from 'fleet-telematics-analytics';
import type { Geofence, GeofenceInput } from 'fleet-telematics-sdk';
import { asJson, type Db } from '../db.js';

interface GeofenceRow {
  tenant_id: string;
  id: string;
  name: string | null;
  type: 'circle' | 'polygon';
  geometry: Extract<GeofenceInput, { type: 'polygon' }>['geometry'] | null;
  center_lat: number | null;
  center_lon: number | null;
  radius_m: number | null;
  created_at: Date;
}

function toGeofence(row: GeofenceRow): Geofence {
  const base = {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    ...(row.name ? { name: row.name } : {}),
  };
  if (row.type === 'circle') {
    return {
      ...base,
      type: 'circle',
      lat: row.center_lat ?? 0,
      lon: row.center_lon ?? 0,
      radiusM: row.radius_m ?? 0,
    };
  }
  return {
    ...base,
    type: 'polygon',
    geometry: row.geometry ?? { type: 'Polygon', coordinates: [] },
  };
}

/** The engine's view, which names the shapes in capitals as Routly's database does. */
export const toShape = (row: GeofenceRow): EngineGeofenceShape => ({
  id: row.id,
  type: row.type === 'circle' ? 'CIRCLE' : 'POLYGON',
  geometry: row.geometry,
  centerLat: row.center_lat,
  centerLon: row.center_lon,
  radius: row.radius_m,
});

export function geofencesRepo(db: Db) {
  return {
    async put(tenantId: string, id: string, input: GeofenceInput): Promise<Geofence> {
      const circle = input.type === 'circle' ? input : null;
      const [row] = await db<GeofenceRow[]>`
        INSERT INTO geofences (tenant_id, id, name, type, geometry, center_lat, center_lon, radius_m)
        VALUES (${tenantId}, ${id}, ${input.name ?? null}, ${input.type},
                ${input.type === 'polygon' ? asJson(db, input.geometry) : null},
                ${circle?.lat ?? null}, ${circle?.lon ?? null}, ${circle?.radiusM ?? null})
        ON CONFLICT (tenant_id, id) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type,
          geometry = EXCLUDED.geometry, center_lat = EXCLUDED.center_lat,
          center_lon = EXCLUDED.center_lon, radius_m = EXCLUDED.radius_m
        RETURNING *`;
      if (!row) throw new Error('Geofence upsert returned no row');
      return toGeofence(row);
    },

    async list(tenantId: string): Promise<Geofence[]> {
      const rows = await db<GeofenceRow[]>`
        SELECT * FROM geofences WHERE tenant_id = ${tenantId} ORDER BY id`;
      return rows.map(toGeofence);
    },

    async remove(tenantId: string, id: string): Promise<boolean> {
      const rows =
        await db`DELETE FROM geofences WHERE tenant_id = ${tenantId} AND id = ${id} RETURNING id`;
      return rows.length > 0;
    },

    async shapesByTenant(tenantIds: string[]): Promise<Map<string, EngineGeofenceShape[]>> {
      const result = new Map<string, EngineGeofenceShape[]>();
      if (tenantIds.length === 0) return result;
      const rows = await db<
        GeofenceRow[]
      >`SELECT * FROM geofences WHERE tenant_id IN ${db(tenantIds)}`;
      for (const row of rows) {
        const list = result.get(row.tenant_id) ?? [];
        list.push(toShape(row));
        result.set(row.tenant_id, list);
      }
      return result;
    },
  };
}

export type GeofencesRepo = ReturnType<typeof geofencesRepo>;
