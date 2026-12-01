import { BUILTIN_CALCULATORS } from '../calculators/engine/builtins.js';
import type { CalculatorsProfile } from '../calculators/engine/schema.js';
import { DEFAULT_FUEL_PROFILE, type FuelProfile } from './fuelProfile.js';
import { DEFAULT_TRIP_PROFILE, type TripProfile } from './tripProfile.js';

export { DEFAULT_TRIP_PROFILE, type TripProfile };
/**
 * The numbers the product currently believes, gathered into one place.
 *
 * Every value here was a module-level constant somewhere in the analysis: the
 * trip thresholds were a `private readonly` field on TripCalculator, the eco
 * weights were `as const` in types/ecodriving.ts, and each analyser carried its
 * own good and poor bands. That was tolerable while nobody could change them.
 * It stopped being tolerable at the point the comment on the trip thresholds
 * had to record that 59% of recorded trips were shorter than the minimum
 * distance, and that fixing it meant editing a constant and shipping a release.
 *
 * These are still the defaults, and a fleet that never opens the settings gets
 * exactly the behaviour it gets today. What changes is that they are now the
 * bottom rung of a ladder rather than the only rung.
 */

/**
 * How a driver is judged.
 *
 * A score is a statement about a person, and these bands decide what it says.
 * The defaults describe a general mixed fleet. They are wrong for a
 * refrigerated operator, whose vehicles idle because the load requires it, and
 * they are unreachable for urban delivery, where `poorAvgExcessKmh` of 15
 * assumes a road you can legally do 15 over.
 */
export interface ScoringProfile {
  /** Component weights. Validated to sum to 1. */
  weights: {
    fuel: number;
    idling: number;
    harsh: number;
    speeding: number;
    rpm: number;
  };
  idling: { goodRatio: number; poorRatio: number };
  rpm: { overRevRpm: number; goodRatio: number; poorRatio: number };
  speeding: { goodAvgExcessKmh: number; poorAvgExcessKmh: number };
  /**
   * Harsh events per 100 km. A construction fleet on rough ground trips the
   * accelerometer constantly, and scoring it against a motorway fleet's 20
   * makes every one of its drivers look reckless.
   */
  harsh: { goodPer100Km: number; poorPer100Km: number };
  /** Below this distance a trip is too short to score fairly, in km. */
  minScoredDistanceKm: number;
  /** What a short trip costs per harsh event, where a rate would be meaningless. */
  shortTripPenaltyPerEvent: number;
}

export const DEFAULT_SCORING_PROFILE: ScoringProfile = {
  weights: { fuel: 0.4, idling: 0.2, harsh: 0.2, speeding: 0.15, rpm: 0.05 },
  idling: { goodRatio: 0.05, poorRatio: 0.5 },
  rpm: { overRevRpm: 2500, goodRatio: 0.02, poorRatio: 0.4 },
  speeding: { goodAvgExcessKmh: 0, poorAvgExcessKmh: 15 },
  harsh: { goodPer100Km: 0, poorPer100Km: 20 },
  minScoredDistanceKm: 0.5,
  shortTripPenaltyPerEvent: 12,
};

/**
 * A fleet's changes to one alert type, keyed by the event type's slug.
 *
 * EventTypeConfig is global and VehicleEventConfig is per vehicle, which left
 * no way to say "this fleet's speeding limit is 90" without writing a row
 * against every vehicle it owns. This is that missing middle, resolved on the
 * same ladder as everything else here and merged between the two.
 */
export interface AlertOverride {
  /** Merged onto the event type's triggerConfig; only the keys that change. */
  triggerConfig?: Record<string, unknown>;
  /** False switches the alert off for this scope without deleting anything. */
  isEnabled?: boolean;
}

export type AlertsProfile = Record<string, AlertOverride>;

/** No overrides: every alert behaves as its event type defines it. */
const DEFAULT_ALERTS_PROFILE: AlertsProfile = {};

export interface AnalysisProfiles {
  trip: TripProfile;
  alerts: AlertsProfile;
  scoring: ScoringProfile;
  fuel: FuelProfile;
  /** Interval-engine calculators, keyed by slug. */
  calculators: CalculatorsProfile;
}

export const DEFAULT_PROFILES: AnalysisProfiles = {
  trip: DEFAULT_TRIP_PROFILE,
  alerts: DEFAULT_ALERTS_PROFILE,
  scoring: DEFAULT_SCORING_PROFILE,
  fuel: DEFAULT_FUEL_PROFILE,
  // The minimum template, delivered as the SYSTEM rung rather than seeded into
  // every organisation: a change to a default then reaches everyone who has not
  // overridden it, which is the whole point of the ladder.
  calculators: BUILTIN_CALCULATORS,
};

export type AnalysisProfileKind = keyof AnalysisProfiles;
