import { DEFAULT_SCORING_PROFILE } from '../../analysis-config/defaults.js';

/**
 * SpeedingAnalyzer
 *
 * Pure, null-safe scoring of speeding excess for a single trip. Produces a
 * 0–100 sub-score from cumulative speeding excess (km/h·sec) normalised by trip
 * duration, giving an average over-limit speed across the whole trip.
 *
 * Less excess -> higher score.
 */

export interface SpeedingInput {
  /** Cumulative max(0, speed - threshold) * sampleSeconds over the trip. */
  speedingExcessKmhSec: number;
  durationSec: number;
}

export interface SpeedingResult {
  score: number;
  /** Average over-limit speed across the trip (km/h), or null. */
  avgExcessKmh: number | null;
}

export function scoreSpeeding(
  input: SpeedingInput,
  bands: {
    goodAvgExcessKmh: number;
    poorAvgExcessKmh: number;
  } = DEFAULT_SCORING_PROFILE.speeding
): SpeedingResult {
  const excess = Number.isFinite(input.speedingExcessKmhSec)
    ? Math.max(0, input.speedingExcessKmhSec)
    : 0;
  const durationSec = input.durationSec;

  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { score: 100, avgExcessKmh: null };
  }

  const avgExcessKmh = excess / durationSec;
  const span = bands.poorAvgExcessKmh - bands.goodAvgExcessKmh;
  const raw = 100 - ((avgExcessKmh - bands.goodAvgExcessKmh) / span) * 100;
  const score = clamp(raw, 0, 100);

  return { score: round2(score), avgExcessKmh: round2(avgExcessKmh) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
