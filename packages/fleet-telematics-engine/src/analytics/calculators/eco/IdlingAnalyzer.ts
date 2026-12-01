import { DEFAULT_SCORING_PROFILE } from '../../analysis-config/defaults.js';

/**
 * IdlingAnalyzer
 *
 * Pure, null-safe scoring of idling behaviour for a single trip. Produces a
 * 0–100 sub-score from the idle ratio (idle time / total trip time).
 *
 * Less idling -> higher score. A small amount of idling (stops at lights, etc.)
 * is unavoidable and lightly penalised; sustained idling is penalised heavily.
 */

/** Neutral score when there is no usable duration to compute a ratio. */
const NEUTRAL_IDLE_SCORE = 100;

export interface IdlingInput {
  idleSec: number;
  durationSec: number;
}

export interface IdlingResult {
  score: number;
  /** idle / total, clamped to [0,1], or null when duration is non-positive. */
  idleRatio: number | null;
}

/**
 * The bands are a parameter because a refrigerated fleet idles because the load
 * requires it, and scoring it against a general fleet's 50% tells that operator
 * the product does not understand their business.
 */
export function scoreIdling(
  input: IdlingInput,
  bands: { goodRatio: number; poorRatio: number } = DEFAULT_SCORING_PROFILE.idling
): IdlingResult {
  const idleSec = Number.isFinite(input.idleSec) ? Math.max(0, input.idleSec) : 0;
  const durationSec = input.durationSec;

  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    // No meaningful trip duration -> nothing to penalise.
    return { score: NEUTRAL_IDLE_SCORE, idleRatio: null };
  }

  const idleRatio = clamp(idleSec / durationSec, 0, 1);

  const span = bands.poorRatio - bands.goodRatio;
  const raw = 100 - ((idleRatio - bands.goodRatio) / span) * 100;
  const score = clamp(raw, 0, 100);

  return { score: round2(score), idleRatio: round2(idleRatio) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
