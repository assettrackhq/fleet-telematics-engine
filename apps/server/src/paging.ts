// ABOUTME: Opaque keyset cursors and the time-range query every list shares.

import type { Page } from 'fleet-telematics-sdk';
import { z } from 'zod';
import { badRequest } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

const cursorSchema = z.object({ t: z.iso.datetime(), id: z.string().optional() });
export type Cursor = z.infer<typeof cursorSchema>;

export const encodeCursor = (cursor: Cursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');

export function decodeCursor(value: string | undefined): Cursor | null {
  if (!value) return null;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
  } catch {
    throw badRequest('Malformed cursor');
  }
}

const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const timeRangeQuery = z.object({
  from: instant.optional(),
  to: instant.optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  cursor: z.string().optional(),
});

/** A missing `to` is now and a missing `from` is a day before it. */
export function resolveRange(query: { from?: Date; to?: Date }, now = new Date()) {
  const to = query.to ?? now;
  const from = query.from ?? new Date(to.getTime() - DAY_MS);
  if (from > to) throw badRequest('`from` is after `to`');
  return { from, to };
}

/**
 * Turns `limit + 1` rows into a page: the extra row says there is more, and the
 * last row kept is where the next page resumes.
 */
export function toPage<T>(rows: T[], limit: number, cursorOf: (row: T) => Cursor): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(cursorOf(last)) : null };
}
