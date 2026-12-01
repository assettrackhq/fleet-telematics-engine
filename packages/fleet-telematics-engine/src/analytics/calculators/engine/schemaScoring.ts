import { z } from 'zod';

/**
 * What makes an interval a driving-score violation, and how much it costs.
 *
 * A calculator without this block is an ordinary interval — a trip, a visit —
 * and never enters the score. One with it names a criterion (for grouping and
 * colour in the UI), the counter that measures its magnitude, and the tiers
 * mapping magnitude to weight and severity. Tiers ascend by `minValue`; the
 * engine takes the highest tier the value reaches.
 *
 * Weights are plain decimals (no penalty multiplier on top — these are
 * edited directly, so nothing needs compensating). Stored on the interval row
 * beside the weight in force, so retuning later never rewrites history.
 */
const scoringTierSchema = z.object({
  /** Inclusive lower bound of the magnitude this tier starts at. */
  minValue: z.number().min(0),
  /** Cost multiplier, two places. Zero means "counts, but costs nothing". */
  weight: z.number().min(0).multipleOf(0.01),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
});

const scoringValueSchema = z.object({
  /** Which counter the tier thresholds read. Must exist on the calculator. */
  counter: z.string().min(1).max(64),
  unit: z.enum(['kmh', 'g', 'ms2', 'rpm', 's']),
});

const scoringFields = {
  /** Groups the violation in the UI and picks its colour. */
  criterion: z.enum([
    'acceleration',
    'braking',
    'cornering',
    'speeding',
    'idling',
    'rpm',
    'sensor',
  ]),
  /** Null for whole-interval criteria (a minute of idling has no peak). */
  value: scoringValueSchema.nullable(),
  tiers: z.array(scoringTierSchema).min(1),
};

export const scoringSchema = z.object(scoringFields).superRefine((scoring, ctx) => {
  for (let i = 1; i < scoring.tiers.length; i++) {
    if (scoring.tiers[i].minValue <= scoring.tiers[i - 1].minValue) {
      ctx.addIssue({
        code: 'custom',
        message: `tiers must ascend by minValue (tier ${i} starts at or below tier ${i - 1})`,
        path: ['tiers', i, 'minValue'],
      });
    }
  }
});

export type Scoring = z.infer<typeof scoringSchema>;
