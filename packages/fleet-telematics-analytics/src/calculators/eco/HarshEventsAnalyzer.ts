import { DEFAULT_SCORING_PROFILE } from '../../analysis-config/defaults.js';

/**
 * HarshEventsAnalyzer
 *
 * Pure, null-safe scoring of harsh driving events (acceleration, braking,
 * cornering) for a single trip. Produces a 0–100 sub-score from the harsh-event
 * rate per 100 km. Counts are REUSED from the HarshEventCalculator (this module
 * does not re-detect harsh events).
 *
 * Fewer harsh events per distance -> higher score. Distance-normalising avoids
 * unfairly penalising long trips.
 */

export interface HarshEventsInput {
  harshAccelCount: number;
  harshBrakeCount: number;
  harshCornerCount: number;
  distanceKm: number;
}

export interface HarshEventsResult {
  score: number;
  totalCount: number;
  /** Events per 100 km, or null when distance was too short. */
  eventsPer100Km: number | null;
}

export interface HarshEventsOptions {
  goodPer100Km: number;
  poorPer100Km: number;
  /** Below this distance a rate per 100 km is unstable; raw counts are used. */
  minDistanceKm: number;
  shortTripPenaltyPerEvent: number;
}

const DEFAULT_HARSH_OPTIONS: HarshEventsOptions = {
  ...DEFAULT_SCORING_PROFILE.harsh,
  minDistanceKm: DEFAULT_SCORING_PROFILE.minScoredDistanceKm,
  shortTripPenaltyPerEvent: DEFAULT_SCORING_PROFILE.shortTripPenaltyPerEvent,
};

export function scoreHarshEvents(
  input: HarshEventsInput,
  options: HarshEventsOptions = DEFAULT_HARSH_OPTIONS
): HarshEventsResult {
  const totalCount =
    nonNeg(input.harshAccelCount) + nonNeg(input.harshBrakeCount) + nonNeg(input.harshCornerCount);

  const distanceKm = Number.isFinite(input.distanceKm) ? input.distanceKm : 0;

  if (distanceKm < options.minDistanceKm) {
    const score = clamp(100 - totalCount * options.shortTripPenaltyPerEvent, 0, 100);
    return { score: round2(score), totalCount, eventsPer100Km: null };
  }

  const eventsPer100Km = (totalCount / distanceKm) * 100;
  const span = options.poorPer100Km - options.goodPer100Km;
  const raw = 100 - ((eventsPer100Km - options.goodPer100Km) / span) * 100;
  const score = clamp(raw, 0, 100);

  return { score: round2(score), totalCount, eventsPer100Km: round2(eventsPer100Km) };
}

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
