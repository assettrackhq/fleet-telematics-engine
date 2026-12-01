// ABOUTME: Tenants: the owners of devices, authenticated by a hashed API key.

import { randomBytes, randomUUID } from 'node:crypto';
import type { CreatedTenant, Tenant } from 'fleet-telematics-sdk';
import { hashKey } from '../auth.js';
import type { Db } from '../db.js';

interface TenantRow {
  id: string;
  name: string;
  ingest_secret: string;
  created_at: Date;
}

const secret = (prefix: string) => `${prefix}${randomBytes(24).toString('base64url')}`;

const toTenant = (row: TenantRow): Tenant => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at.toISOString(),
  ingestSecret: row.ingest_secret,
});

export function tenantsRepo(db: Db) {
  return {
    async create(name: string): Promise<CreatedTenant> {
      const apiKey = secret('fte_');
      const [row] = await db<TenantRow[]>`
        INSERT INTO tenants (id, name, api_key_hash, ingest_secret)
        VALUES (${randomUUID()}, ${name}, ${hashKey(apiKey)}, ${secret('fti_')})
        RETURNING id, name, ingest_secret, created_at`;
      if (!row) throw new Error('Tenant insert returned no row');
      return { ...toTenant(row), apiKey };
    },

    async list(): Promise<Tenant[]> {
      const rows = await db<TenantRow[]>`
        SELECT id, name, ingest_secret, created_at FROM tenants ORDER BY created_at, id`;
      return rows.map(toTenant);
    },

    async remove(id: string): Promise<boolean> {
      const rows = await db`DELETE FROM tenants WHERE id = ${id} RETURNING id`;
      return rows.length > 0;
    },

    async idByKeyHash(hash: string): Promise<string | null> {
      const [row] = await db<{ id: string }[]>`SELECT id FROM tenants WHERE api_key_hash = ${hash}`;
      return row?.id ?? null;
    },

    /** The secret provider webhooks authenticate with, or null for an unknown tenant. */
    async ingestSecret(id: string): Promise<string | null> {
      const [row] = await db<{ ingest_secret: string }[]>`
        SELECT ingest_secret FROM tenants WHERE id = ${id}`;
      return row?.ingest_secret ?? null;
    },
  };
}

export type TenantsRepo = ReturnType<typeof tenantsRepo>;
