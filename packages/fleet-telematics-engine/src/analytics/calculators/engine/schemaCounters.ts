import { z } from 'zod';

/**
 * What an interval remembers.
 *
 * These have to be self-sufficient. The raw telemetry they are computed from is
 * on a seven-day TTL in ClickHouse — the design spec assumes it is kept for
 * ever and that is not true of this deployment — so anything a report will want
 * next month has to be a counter now, not a query later.
 */
export const counterSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('parameter'),
    sensor: z.string().min(1).max(64),
    method: z.enum(['first', 'last', 'min', 'max', 'avg', 'sum']),
    as: z.string().min(1).max(64),
  }),
  z.object({ type: z.literal('duration'), as: z.string().min(1).max(64).default('duration') }),
  z.object({ type: z.literal('route'), as: z.string().min(1).max(64).default('route') }),
  z.object({
    type: z.literal('distance'),
    as: z.string().min(1).max(64).default('distance'),
  }),
  /**
   * Peak by which a reading cleared a threshold: `max(sensor − threshold, 0)`.
   *
   * A plain `max` cannot say it — the speeding tiers are on kilometres over the
   * limit, not on absolute speed, and the limit lives in the selector
   * expression where no counter can read it. The threshold sits beside the
   * tiers instead, so retuning the limit moves both together through the
   * profile ladder.
   */
  z.object({
    type: z.literal('excess'),
    sensor: z.string().min(1).max(64),
    threshold: z.number(),
    as: z.string().min(1).max(64),
  }),
]);

export type Counter = z.infer<typeof counterSchema>;
