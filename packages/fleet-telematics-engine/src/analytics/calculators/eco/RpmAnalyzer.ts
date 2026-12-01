import { DEFAULT_SCORING_PROFILE } from '../../analysis-config/defaults.js';

/**
 * RpmAnalyzer
 *
 * Pure, null-safe scoring of engine over-revving for a single trip. Produces a
 * 0–100 sub-score from the over-rev ratio (fraction of samples above the
 * over-rev threshold).
 *
 * RPM is not part of standard telemetry. When it is absent the analyzer returns
 * a null score so the scoring engine can redistribute its weight. The
 * accumulation of the over-rev ratio happens in the EcoDrivingCalculator (which
 * probes rawData for an RPM field); this analyzer only scores the ratio.
 */

/** Over-rev ratio at/under which the score is perfect (100). */

/** Over-rev ratio at/above which the score is zero. */

export interface RpmInput {
  /** Fraction (0–1) of samples above the over-rev threshold, or null. */
  overRevRatio: number | null;
  /** Whether any RPM telemetry was present for the trip. */
  hasRpm: boolean;
}

export interface RpmResult {
  /** 0–100 sub-score, or null when RPM telemetry was absent. */
  score: number | null;
}

export function scoreRpm(
  input: RpmInput,
  bands: { goodRatio: number; poorRatio: number } = DEFAULT_SCORING_PROFILE.rpm
): RpmResult {
  if (!input.hasRpm || input.overRevRatio === null || !Number.isFinite(input.overRevRatio)) {
    return { score: null };
  }

  const ratio = clamp(input.overRevRatio, 0, 1);
  const span = bands.poorRatio - bands.goodRatio;
  const raw = 100 - ((ratio - bands.goodRatio) / span) * 100;
  const score = clamp(raw, 0, 100);

  return { score: round2(score) };
}

/**
 * Probe a raw telemetry record for an engine-RPM value. Returns null when no
 * recognised RPM field is present. Provider-agnostic: checks the common Flespi
 * / generic keys.
 */
export function extractRpm(rawData: Record<string, unknown> | undefined | null): number | null {
  if (!rawData || typeof rawData !== 'object') return null;

  const candidates = ['engine.rpm', 'can.engine.rpm', 'ti_engine_rpm', 'engine_rpm', 'rpm'];

  for (const key of candidates) {
    const value = (rawData as Record<string, unknown>)[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return value;
    }
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
