// ABOUTME: The telemetry store is keyed by ident alone, so two tenants could collide; a tenant prefix keeps them apart.

/** What an ident is called inside the telemetry store. */
export const storeIdent = (tenantId: string, ident: string): string => `${tenantId}:${ident}`;

export function publicIdent(tenantId: string, stored: string): string {
  const prefix = `${tenantId}:`;
  return stored.startsWith(prefix) ? stored.slice(prefix.length) : stored;
}
