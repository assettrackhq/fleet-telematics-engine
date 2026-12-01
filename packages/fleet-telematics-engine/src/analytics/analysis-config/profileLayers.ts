import type { AnalysisScope, ProfileLayer } from './resolve.js';

/**
 * The group and everything above it, nearest first.
 *
 * A cycle would hang the walk, so visited ids end it. Groups are a tree by
 * intent, but nothing in the schema enforces that a parent chain terminates.
 */
export function ancestry(groupId: string | null, parentOf: Map<string, string | null>): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current = groupId;

  while (current && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    current = parentOf.get(current) ?? null;
  }

  return chain;
}

type ProfileRow = {
  id: string;
  scope: string;
  config: unknown;
  version: number;
};

export function toLayer(row: ProfileRow, scope: AnalysisScope): ProfileLayer {
  return {
    scope,
    // The version travels in the id so a stamped trip records not merely which
    // profile applied but which revision of it.
    id: `${row.id}@${row.version}`,
    version: row.version,
    config: (row.config ?? {}) as Record<string, unknown>,
  };
}

export function index<T extends { scope: string }>(
  rows: T[],
  scope: string,
  key: (row: T) => string | null
): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (row.scope !== scope) continue;
    const k = key(row);
    if (k) map.set(k, row);
  }
  return map;
}
