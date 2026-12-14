import { z } from 'zod';
import { expressionSchema } from '../../../ingest/index.js';
import { counterSchema } from './schemaCounters.js';
import { scoringSchema } from './schemaScoring.js';

export type { Counter } from './schemaCounters.js';
export type { Scoring } from './schemaScoring.js';

/**
 * What a calculator is, as a document.
 *
 * Not a row in a table of its own: these live in the analysis-profile ladder,
 * keyed by slug, under the `CALCULATORS` kind. The ladder already resolves
 * SYSTEM → ORGANIZATION → GROUP → VEHICLE by diff and is covered against a real
 * database; a second scoping mechanism would only be a second thing to keep in
 * step. That is also why an interval stores the slug and the document version
 * rather than a foreign key — nothing dereferences a calculator id, and a
 * synthetic one is worse than none.
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** What Intl accepts is what the selector can read hours in. */
function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Every message where this holds is in the active state. Selectors AND together. */
const selectorSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('expression'),
    /** Validated at save time — a rule that cannot parse should fail while
     *  somebody is looking at it, not silently never fire. */
    expr: expressionSchema('selector'),
  }),
  z.object({
    type: z.literal('geofence'),
    /**
     * Empty asks about the calculator's partition instead of a fixed list,
     * which is what makes one visit calculator work for every geofence a fleet
     * has rather than needing one per geofence.
     */
    geofences: z.array(z.string().uuid()).default([]),
    /** False asks the opposite question, which is the more useful one. */
    inside: z.boolean().default(true),
  }),
  z.object({
    type: z.literal('datetime'),
    /** ISO weekdays, Monday is 1. Empty means every day. */
    days: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    from: z.string().regex(TIME).optional(),
    to: z.string().regex(TIME).optional(),
    /** IANA zone `days`, `from` and `to` are read in. */
    zone: z.string().refine(isTimeZone, 'Unknown time zone').default('UTC'),
  }),
  z.object({
    type: z.literal('activity'),
    /** Active only while another calculator's interval is open. */
    calculator: z.string().min(1).max(64),
  }),
]);

export type Selector = z.infer<typeof selectorSchema>;

/**
 * How the active state becomes an interval.
 *
 * Duration lives here rather than among the selectors on purpose: "speeding for
 * thirty seconds" is one condition held over time, not two conditions, and
 * expressing it as a selector would make the engine unable to tell the
 * difference between a rule that debounces and one that fires on every message.
 */
/**
 * What splits one calculator into several parallel intervals.
 *
 * Without it a calculator has one interval per vehicle at a time, which is
 * right for a trip and wrong for a geofence visit: a vehicle that leaves depot
 * A and enters depot B has ended one visit and begun another, and a single
 * state can only say "still inside something".
 *
 * The partition key is carried on the interval, so a report can group by it.
 */
const partitionSchema = z.discriminatedUnion('type', [
  /** One interval per geofence the vehicle is inside. */
  z.object({ type: z.literal('geofence') }),
  /** One per distinct value of a sensor — a trailer, a driver key, a tool. */
  z.object({ type: z.literal('sensor'), sensor: z.string().min(1).max(64) }),
]);

export type Partition = z.infer<typeof partitionSchema>;

const behaviorSchema = z.object({
  /** ON must hold this long before an interval opens. Debounces a noisy sensor. */
  minActiveS: z.number().int().min(0).max(86_400).default(0),
  /** Force-close past this, so a stuck sensor cannot leave an interval open for ever. */
  maxActiveS: z.number().int().min(1).max(604_800).nullable().default(null),
  /** Gaps shorter than this merge, so one stop at a light is not two trips. */
  maxInactiveS: z.number().int().min(0).max(86_400).default(0),
  /** Closed intervals shorter than this are dropped rather than stored. */
  minDurationS: z.number().int().min(0).max(86_400).default(0),
  /**
   * And longer than this are dropped too, which is not the same as
   * `maxActiveS`.
   *
   * `maxActiveS` force-closes and stores what it closed; this discards. The
   * difference is the whole definition of a stop: standing still for two
   * minutes is a stop, standing still for an hour is a parking, and clamping
   * the hour to five minutes would file it as the wrong thing rather than
   * leaving it to the calculator that owns it.
   */
  maxDurationS: z.number().int().min(1).max(604_800).nullable().default(null),
  /**
   * Closed intervals that covered less than this are dropped too.
   *
   * A duration threshold alone cannot express what a trip is: a vehicle
   * shunting around a yard for two minutes clears any time limit and is still
   * not a journey. The old trip calculator has had `minTripDistanceKm` since
   * before this engine existed, and dropping it here would have made every
   * manoeuvre a trip the moment the readers switched over.
   *
   * Needs a `distance` counter to measure; without one there is nothing to
   * compare and the threshold does not apply.
   */
  minDistanceKm: z.number().min(0).max(10_000).nullable().default(null),
});

const notificationsSchema = z.object({
  /** Fire when it opens — optionally only if it is still open after a delay. */
  onStart: z
    .object({ delayS: z.number().int().min(0).max(86_400).default(0) })
    .nullable()
    .default(null),
  onEnd: z.object({}).nullable().default(null),
});

export const calculatorSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(64)
    // The slug is the interval's `type` and appears in URLs and report columns.
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Lower case, digits and hyphens'),
  name: z.string().min(1).max(120).optional(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('LOW'),
  isEnabled: z.boolean().default(true),
  /** Absent means one interval per vehicle, which is what most calculators want. */
  partitionBy: partitionSchema.nullable().default(null),
  /** Empty would be active always, which is a mistake rather than a rule. */
  selectors: z.array(selectorSchema).min(1),
  behavior: behaviorSchema.default(() => behaviorSchema.parse({})),
  counters: z.array(counterSchema).default([]),
  notifications: notificationsSchema.default(() => notificationsSchema.parse({})),
  /** Absent means an ordinary interval, outside the driving score. */
  scoring: scoringSchema.nullable().default(null),
});

export type Calculator = z.infer<typeof calculatorSchema>;

/** The document the ladder stores: slug → calculator. */
export const calculatorsProfileSchema = z.record(z.string(), calculatorSchema);

export type CalculatorsProfile = z.infer<typeof calculatorsProfileSchema>;
