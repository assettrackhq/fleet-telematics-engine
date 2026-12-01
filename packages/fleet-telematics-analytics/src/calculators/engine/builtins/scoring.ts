/**
 * The driving-score block of the built-in calculators that carry one.
 *
 * Mirrored in `@routly/shared`, which the frontend mocks read without pulling in
 * this package; a Routly test fails if the two drift apart.
 */

export type ScoringCriterion =
  | 'acceleration'
  | 'braking'
  | 'cornering'
  | 'speeding'
  | 'idling'
  | 'rpm'
  | 'sensor';

export interface ScoringTier {
  minValue: number;
  weight: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface BuiltinScoring {
  criterion: ScoringCriterion;
  value: { counter: string; unit: 'kmh' | 'g' | 'ms2' | 'rpm' | 's' } | null;
  tiers: ScoringTier[];
}

export const BUILTIN_SCORING = {
  speeding: {
    criterion: 'speeding',
    value: { counter: 'maxExcess', unit: 'kmh' },
    tiers: [
      { minValue: 0, weight: 1, severity: 'LOW' },
      { minValue: 20, weight: 3, severity: 'MEDIUM' },
      { minValue: 40, weight: 6, severity: 'HIGH' },
    ],
  },
  harshAcceleration: {
    criterion: 'acceleration',
    value: { counter: 'peakG', unit: 'g' },
    tiers: [
      { minValue: 0, weight: 2, severity: 'MEDIUM' },
      { minValue: 0.45, weight: 4, severity: 'HIGH' },
    ],
  },
  harshBraking: {
    criterion: 'braking',
    value: { counter: 'peakG', unit: 'g' },
    tiers: [
      { minValue: 0, weight: 3, severity: 'MEDIUM' },
      { minValue: 0.5, weight: 6, severity: 'HIGH' },
    ],
  },
  harshCornering: {
    criterion: 'cornering',
    value: { counter: 'peakG', unit: 'g' },
    tiers: [
      { minValue: 0, weight: 2, severity: 'MEDIUM' },
      { minValue: 0.45, weight: 4, severity: 'HIGH' },
    ],
  },
} satisfies Record<string, BuiltinScoring>;
