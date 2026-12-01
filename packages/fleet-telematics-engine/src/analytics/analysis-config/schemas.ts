import { z } from 'zod';
import { calculatorsProfileSchema } from '../calculators/engine/schema.js';
import { fuelProfileSchema } from './fuelSchema.js';
import { tripProfileSchema, tripShape } from './tripSchema.js';

/**
 * What an operator is allowed to store.
 *
 * Two shapes per profile, and the difference matters. A stored layer is a diff,
 * so nearly everything is optional. The resolved config is the whole thing, and
 * that is where the rules between fields are checked — a layer that sets only a
 * lower bound cannot know what the upper one will resolve to.
 */

const positive = z.number().positive();
const ratio = z.number().min(0).max(1);
/**
 * Weights are all-or-nothing.
 *
 * A layer that set only `fuel` would leave the five no longer summing to one,
 * and the resulting score would be quietly on a different scale from every
 * other fleet's. Setting them together forces the operator to decide what the
 * other components are worth, which is the actual question.
 */
const weightsSchema = z
  .object({
    fuel: ratio,
    idling: ratio,
    harsh: ratio,
    speeding: ratio,
    rpm: ratio,
  })
  .refine((w) => Math.abs(w.fuel + w.idling + w.harsh + w.speeding + w.rpm - 1) < 1e-9, {
    message: 'weights must sum to 1',
  });

const bandSchema = <T extends z.ZodRawShape>(shape: T) => z.object(shape);

const scoringProfileSchema = z.object({
  weights: weightsSchema,
  idling: bandSchema({ goodRatio: ratio, poorRatio: ratio }).refine(
    (b) => b.goodRatio < b.poorRatio,
    { message: 'goodRatio must be below poorRatio', path: ['goodRatio'] }
  ),
  rpm: bandSchema({
    overRevRpm: positive.max(20000),
    goodRatio: ratio,
    poorRatio: ratio,
  }).refine((b) => b.goodRatio < b.poorRatio, {
    message: 'goodRatio must be below poorRatio',
    path: ['goodRatio'],
  }),
  speeding: bandSchema({
    goodAvgExcessKmh: z.number().min(0).max(100),
    poorAvgExcessKmh: z.number().min(0).max(100),
  }).refine((b) => b.goodAvgExcessKmh < b.poorAvgExcessKmh, {
    message: 'goodAvgExcessKmh must be below poorAvgExcessKmh',
    path: ['goodAvgExcessKmh'],
  }),
  harsh: bandSchema({
    goodPer100Km: z.number().min(0).max(1000),
    poorPer100Km: z.number().min(0).max(1000),
  }).refine((b) => b.goodPer100Km < b.poorPer100Km, {
    message: 'goodPer100Km must be below poorPer100Km',
    path: ['goodPer100Km'],
  }),
  minScoredDistanceKm: z.number().min(0).max(100),
  shortTripPenaltyPerEvent: z.number().min(0).max(100),
  /**
   * Driving Score (`apps/docs/docs/concepts/driving-score.md`): the 0–100 score
   * over Activity violations. Absent means the fleet has not switched it on —
   * the EcoScore machinery above keeps answering alone.
   */
  drivingScore: z
    .object({
      /** What a violation costs against: kilometres, or seconds of driving. */
      metric: z.enum(['distance', 'duration']).default('distance'),
      bands: z
        .object({
          excellent: z.number().min(0).max(100),
          good: z.number().min(0).max(100),
          average: z.number().min(0).max(100),
        })
        .default({ excellent: 95, good: 80, average: 60 })
        .refine((b) => b.excellent > b.good && b.good > b.average, {
          message: 'bands must descend excellent > good > average',
        }),
      /** Below this distance there is no score, only a null. */
      minDistanceKm: z.number().min(0).max(1000).default(10),
      /**
       * Violations count from this moment; anything older predates the
       * criteria and would mix scored with unscored history. The UI shows an
       * empty "collecting data" state before it.
       */
      since: z.string().datetime().nullable().default(null),
    })
    .optional(),
});

/**
 * Alert overrides are keyed by event-type slug, so the shape is a record rather
 * than a fixed object. The trigger config inside is not validated field by
 * field here: each event type defines its own trigger shape, and the engine
 * that reads it is the only thing that knows which. What is checked is that the
 * override is the right kind of thing — an object of known keys, not a number
 * or an array — so a malformed write cannot reach the ingest path.
 */
const alertOverrideSchema = z.object({
  triggerConfig: z.record(z.string(), z.unknown()).optional(),
  isEnabled: z.boolean().optional(),
});

const alertsProfileSchema = z.record(z.string().min(1), alertOverrideSchema);

export const RESOLVED_SCHEMAS = {
  trip: tripProfileSchema,
  alerts: alertsProfileSchema,
  scoring: scoringProfileSchema,
  fuel: fuelProfileSchema,
} as const;

/**
 * The stored-layer shapes: every top-level key optional, nested groups still
 * whole. `weights` stays atomic for the reason above; the bands stay whole so
 * `goodRatio < poorRatio` remains checkable where it is written rather than
 * only after resolution.
 */
export const LAYER_SCHEMAS = {
  trip: z.object(tripShape).partial(),
  alerts: alertsProfileSchema,
  scoring: scoringProfileSchema.partial(),
  fuel: fuelProfileSchema.partial(),
  // Whole documents rather than partial: a calculator is defined by all of its
  // parts together, and half of one is not a weaker override — it is a rule
  // with no selectors, or with no behaviour, which the engine would run.
  calculators: calculatorsProfileSchema,
} as const;
