/**
 * EcoScoringEngine
 *
 * Combines the per-component analyzers into a single 0–100 EcoScore for a trip.
 *
 * Weights (RPM present): fuel 40%, idling 20%, harsh 20%, speeding 15%, rpm 5%.
 * When RPM telemetry is absent, the 5% over-rev weight is redistributed
 * PROPORTIONALLY across the remaining four components so the weights still sum
 * to 1.0:
 *
 *   w'_i = w_i + w_i / (1 - w_rpm) * w_rpm   for i in {fuel, idling, harsh, speeding}
 *
 * which simplifies to  w'_i = w_i / (1 - w_rpm).
 *
 * Severity: Green >= 80, Yellow 60–79, Red < 60.
 *
 * Pure and deterministic — all inputs are the accumulated TripEcoMetrics.
 */

import {
  ECO_SEVERITY_THRESHOLDS,
  ECO_WEIGHTS,
  type EcoBreakdown,
  type EcoComponentScore,
  type EcoScore,
  type SeverityLevel,
  type TripEcoMetrics,
} from '../types/index.js';
import type { ScoringProfile } from '../analysis-config/defaults.js';
import { DEFAULT_SCORING_PROFILE } from '../analysis-config/defaults.js';
import { scoreFuelEfficiency } from '../calculators/eco/FuelEfficiencyEngine.js';
import { scoreHarshEvents } from '../calculators/eco/HarshEventsAnalyzer.js';
import { scoreIdling } from '../calculators/eco/IdlingAnalyzer.js';
import { scoreRpm } from '../calculators/eco/RpmAnalyzer.js';
import { scoreSpeeding } from '../calculators/eco/SpeedingAnalyzer.js';

/**
 * The profile decides what "good" means, so it travels with the metrics.
 *
 * The default is the shipped one, which keeps every existing caller and the
 * reports built on them unchanged. A fleet that has configured nothing is
 * scored exactly as before.
 */
export function computeEcoScore(
  metrics: TripEcoMetrics,
  profile: ScoringProfile = DEFAULT_SCORING_PROFILE
): EcoScore {
  const fuel = scoreFuelEfficiency({
    distanceKm: metrics.distanceKm,
    fuelConsumedLiters: metrics.fuelConsumedLiters,
  });
  const idling = scoreIdling(
    {
      idleSec: metrics.idleSec,
      durationSec: metrics.durationSec,
    },
    profile.idling
  );
  const harsh = scoreHarshEvents(
    {
      harshAccelCount: metrics.harshAccelCount,
      harshBrakeCount: metrics.harshBrakeCount,
      harshCornerCount: metrics.harshCornerCount,
      distanceKm: metrics.distanceKm,
    },
    {
      ...profile.harsh,
      minDistanceKm: profile.minScoredDistanceKm,
      shortTripPenaltyPerEvent: profile.shortTripPenaltyPerEvent,
    }
  );
  const speeding = scoreSpeeding(
    {
      speedingExcessKmhSec: metrics.speedingExcessKmhSec,
      durationSec: metrics.durationSec,
    },
    profile.speeding
  );
  const rpm = scoreRpm(
    { overRevRatio: metrics.rpmOverRevRatio, hasRpm: metrics.hasRpm },
    profile.rpm
  );

  const rpmIncluded = rpm.score !== null;

  // Effective weights: redistribute the rpm weight proportionally when absent.
  const weights = effectiveWeights(rpmIncluded, profile.weights);

  const fuelComp = component(fuel.score, weights.fuel);
  const idlingComp = component(idling.score, weights.idling);
  const harshComp = component(harsh.score, weights.harsh);
  const speedingComp = component(speeding.score, weights.speeding);
  const rpmComp: EcoComponentScore | null = rpmIncluded
    ? component(rpm.score as number, weights.rpm)
    : null;

  const total =
    fuelComp.weighted +
    idlingComp.weighted +
    harshComp.weighted +
    speedingComp.weighted +
    (rpmComp?.weighted ?? 0);

  const score = round2(clamp(total, 0, 100));

  const breakdown: EcoBreakdown = {
    fuel: fuelComp,
    idling: idlingComp,
    harsh: harshComp,
    speeding: speedingComp,
    rpm: rpmComp,
    rpmIncluded,
    metrics,
  };

  return { score, level: toSeverity(score), breakdown };
}

/**
 * Resolve component weights, redistributing the RPM weight proportionally
 * across the other four when RPM telemetry is absent.
 */
export function effectiveWeights(
  rpmIncluded: boolean,
  weights: ScoringProfile['weights'] = ECO_WEIGHTS
): {
  fuel: number;
  idling: number;
  harsh: number;
  speeding: number;
  rpm: number;
} {
  if (rpmIncluded) {
    return { ...weights };
  }
  // A fleet may weight rpm at zero, in which case there is nothing to spread
  // and the divisor would be 1 anyway; guard the degenerate all-rpm case.
  const divisor = 1 - weights.rpm || 1;
  return {
    fuel: weights.fuel / divisor,
    idling: weights.idling / divisor,
    harsh: weights.harsh / divisor,
    speeding: weights.speeding / divisor,
    rpm: 0,
  };
}

export function toSeverity(score: number): SeverityLevel {
  if (score >= ECO_SEVERITY_THRESHOLDS.green) return 'Green';
  if (score >= ECO_SEVERITY_THRESHOLDS.yellow) return 'Yellow';
  return 'Red';
}

function component(score: number, weight: number): EcoComponentScore {
  return {
    score: round2(score),
    weight: round4(weight),
    weighted: round2(score * weight),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
