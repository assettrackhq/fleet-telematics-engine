import { z } from 'zod';
import type { RawMessage } from '../types.js';

const arraySchema = z.array(z.record(z.string(), z.unknown()));
const wrappedSchema = z.object({ messages: z.array(z.record(z.string(), z.unknown())) });

/**
 * Parse a Flespi webhook payload.
 * Accepts either a direct array of messages or an object with a `messages` field.
 */
export function parseFlespiPayload(body: unknown): RawMessage[] | null {
  const arrayResult = arraySchema.safeParse(body);
  if (arrayResult.success) return arrayResult.data;

  const wrappedResult = wrappedSchema.safeParse(body);
  if (wrappedResult.success) return wrappedResult.data.messages;

  return null;
}
