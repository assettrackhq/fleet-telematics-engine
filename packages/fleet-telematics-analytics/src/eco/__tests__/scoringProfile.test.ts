import { describe, expect, it } from 'vitest';
import type { TripEcoMetrics } from '../../types/index.js';
import { DEFAULT_SCORING_PROFILE } from '../../analysis-config/defaults.js';
import { computeEcoScore, effectiveWeights } from '../EcoScoringEngine.js';

/** A trip that spends a third of its time idling and is otherwise clean. */
const idlingTrip: TripEcoMetrics = {
  distanceKm: 40,
  durationSec: 3600,
  idleSec: 1200,
  engineOnSec: 3600,
  harshAccelCount: 0,
  harshBrakeCount: 0,
  harshCornerCount: 0,
  speedingExcessKmhSec: 0,
  fuelConsumedLiters: null,
  fuelCoverage: null,
  rpmAvg: null,
  rpmPeak: null,
  rpmOverRevRatio: null,
  hasRpm: false,
};

describe('scoring against a configured profile', () => {
  it('penalises a third of the trip idling on the shipped defaults', () => {
    const { breakdown } = computeEcoScore(idlingTrip);
    // 33% idle against a 5%-good / 50%-poor band is most of the way to poor.
    expect(breakdown.idling.score).toBeLessThan(45);
  });

  it('stops punishing a reefer for idling when the fleet says so', () => {
    // A refrigerated van idles because the load requires it. Same trip.
    const reefer = {
      ...DEFAULT_SCORING_PROFILE,
      idling: { goodRatio: 0.4, poorRatio: 0.95 },
    };

    const { breakdown } = computeEcoScore(idlingTrip, reefer);
    expect(breakdown.idling.score).toBe(100);
  });

  it('changes the total when the weights change, not merely the sub-score', () => {
    const base = computeEcoScore(idlingTrip);
    const idlingBarelyCounts = computeEcoScore(idlingTrip, {
      ...DEFAULT_SCORING_PROFILE,
      weights: { fuel: 0.4, idling: 0.05, harsh: 0.3, speeding: 0.2, rpm: 0.05 },
    });

    expect(idlingBarelyCounts.score).toBeGreaterThan(base.score);
  });

  it('redistributes a configured weight set when rpm is absent', () => {
    const weights = { fuel: 0.4, idling: 0.05, harsh: 0.3, speeding: 0.2, rpm: 0.05 };
    const effective = effectiveWeights(false, weights);

    expect(effective.rpm).toBe(0);
    const sum =
      effective.fuel + effective.idling + effective.harsh + effective.speeding + effective.rpm;
    expect(sum).toBeCloseTo(1, 9);
  });

  it('survives a fleet that weights rpm at zero', () => {
    // 1 - 0 is 1, so the guard matters only for the degenerate all-rpm case,
    // but a zero here must not produce NaN scores.
    const weights = { fuel: 0.4, idling: 0.2, harsh: 0.25, speeding: 0.15, rpm: 0 };
    const effective = effectiveWeights(false, weights);

    expect(Number.isFinite(effective.fuel)).toBe(true);
    expect(effective.fuel).toBeCloseTo(0.4, 9);
  });
});
