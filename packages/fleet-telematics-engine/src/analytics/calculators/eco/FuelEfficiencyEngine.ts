/**
 * FuelEfficiencyEngine
 *
 * Pure, null-safe scoring of fuel efficiency for a single trip. Produces a
 * 0–100 sub-score from fuel consumption per 100 km (L/100km).
 *
 * Lower consumption -> higher score. When fuel telemetry is unavailable (null
 * consumption) OR the trip is too short to be meaningful, returns a neutral
 * score so a vehicle without a fuel sensor is neither rewarded nor penalised.
 */

/** Below this distance a trip is too short to derive a reliable L/100km. */
const MIN_DISTANCE_KM = 0.5;

/**
 * Consumption (L/100km) that maps to a perfect score. At/under this value the
 * fuel sub-score is 100. Tuned for typical light commercial vehicles.
 *
 * That tuning does not describe a fleet of loaded trucks. Of fifteen
 * replayed trips with enough sensor coverage to measure, the median came out at
 * 78.5 L/100km and the lowest at 44.7 — every one of them lands on zero against
 * a band that ends at 25, so no driver there can score anything on fuel however
 * they drive. Two things stand behind that figure and neither is settled: these
 * vehicles lose fuel in quantity while standing with the engine on, which
 * distance cannot account for, and none of them reports an odometer, so
 * distance is the GPS path and nothing corroborates it.
 *
 * Widening the band would move every driver's score, so it is a decision for
 * whoever owns the scoring rather than a constant to quietly raise here. What
 * such a fleet most likely needs is a denominator other than distance.
 */
const EXCELLENT_L_PER_100KM = 5;

/** Consumption (L/100km) that maps to a zero score. */
const POOR_L_PER_100KM = 25;

/**
 * Outside this band the figure describes a broken sensor rather than a driver,
 * and scoring it would blame the wrong thing. A loaded truck in city traffic
 * tops out near 60 L/100km; nothing on wheels covers 100 km on under a litre.
 * Both ends therefore fall back to neutral rather than to 0 or 100.
 */
const IMPLAUSIBLE_ABOVE_L_PER_100KM = 100;
const IMPLAUSIBLE_BELOW_L_PER_100KM = 1;

/** Neutral score used when fuel data is missing, unusable or too short to trust. */
export const NEUTRAL_FUEL_SCORE = 75;

export interface FuelEfficiencyInput {
  distanceKm: number;
  fuelConsumedLiters: number | null;
}

export interface FuelEfficiencyResult {
  /** 0–100 sub-score. */
  score: number;
  /** Computed L/100km, or null when not derivable. */
  litersPer100Km: number | null;
  /** Whether real fuel data drove the score (false => neutral fallback). */
  hasData: boolean;
}

export function scoreFuelEfficiency(input: FuelEfficiencyInput): FuelEfficiencyResult {
  const { distanceKm, fuelConsumedLiters } = input;

  if (
    fuelConsumedLiters === null ||
    !Number.isFinite(fuelConsumedLiters) ||
    fuelConsumedLiters < 0 ||
    distanceKm < MIN_DISTANCE_KM ||
    !Number.isFinite(distanceKm)
  ) {
    return { score: NEUTRAL_FUEL_SCORE, litersPer100Km: null, hasData: false };
  }

  const litersPer100Km = (fuelConsumedLiters / distanceKm) * 100;

  if (
    litersPer100Km > IMPLAUSIBLE_ABOVE_L_PER_100KM ||
    litersPer100Km < IMPLAUSIBLE_BELOW_L_PER_100KM
  ) {
    return { score: NEUTRAL_FUEL_SCORE, litersPer100Km: round2(litersPer100Km), hasData: false };
  }

  // Linear interpolation between excellent (100) and poor (0), clamped.
  const span = POOR_L_PER_100KM - EXCELLENT_L_PER_100KM;
  const raw = 100 - ((litersPer100Km - EXCELLENT_L_PER_100KM) / span) * 100;
  const score = clamp(raw, 0, 100);

  return {
    score: round2(score),
    litersPer100Km: round2(litersPer100Km),
    hasData: true,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
