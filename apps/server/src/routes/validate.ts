// ABOUTME: Parses a request part with a zod schema; a failure becomes a 400 naming the first bad field.

import type { z } from 'zod';
import { badRequest } from '../errors.js';

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue?.path.join('.');
  throw badRequest(path ? `${path}: ${issue?.message}` : (issue?.message ?? 'Invalid request'));
}
