import { describe, expect, it } from 'vitest';
import type { TripEcoMetrics } from '../../types/index.js';
import { ECO_WEIGHTS } from '../../types/index.js';
import { computeEcoScore, effectiveWeights, toSeverity } from '../EcoScoringEngine.js';

function metrics(overrides: Partial<TripEcoMetrics> = {}): TripEcoMetrics {
  return {
    distanceKm: 50,
    durationSec: 3600,
    idleSec: 0,
    harshAccelCount: 0,
    harshBrakeCount: 0,
    harshCornerCount: 0,
    speedingExcessKmhSec: 0,
    fuelConsumedLiters: 2.5, // 5 L/100km -> perfect fuel
    fuelCoverage: 1,
    engineOnSec: 3600,
    rpmAvg: null,
    rpmPeak: null,
    rpmOverRevRatio: null,
    hasRpm: false,
    ...overrides,
  };
}

describe('EcoScoringEngine weights', () => {
  it('applies the documented weights when RPM is present', () => {
    const w = effectiveWeights(true);
    expect(w.fuel).toBeCloseTo(0.4);
    expect(w.idling).toBeCloseTo(0.2);
    expect(w.harsh).toBeCloseTo(0.2);
    expect(w.speeding).toBeCloseTo(0.15);
    expect(w.rpm).toBeCloseTo(0.05);
    expect(w.fuel + w.idling + w.harsh + w.speeding + w.rpm).toBeCloseTo(1);
  });

  it('a perfect trip scores 100 and is Green', () => {
    const eco = computeEcoScore(
      metrics({ hasRpm: true, rpmOverRevRatio: 0, rpmAvg: 1500, rpmPeak: 2000 })
    );
    expect(eco.score).toBe(100);
    expect(eco.level).toBe('Green');
    expect(eco.breakdown.rpmIncluded).toBe(true);
    expect(eco.breakdown.rpm).not.toBeNull();
  });

  it('weighted contributions sum to the final score', () => {
    const eco = computeEcoScore(
      metrics({
        fuelConsumedLiters: 7.5, // 15 L/100km -> 50
        idleSec: 1800, // 50% idle -> 0
        harshAccelCount: 5, // 10/100km -> 50
        harshBrakeCount: 0,
        harshCornerCount: 0,
        speedingExcessKmhSec: 0, // 100
        hasRpm: true,
        rpmOverRevRatio: 0.21, // ~mid -> 50
        rpmAvg: 2600,
        rpmPeak: 4000,
      })
    );
    const b = eco.breakdown;
    const sum =
      b.fuel.weighted +
      b.idling.weighted +
      b.harsh.weighted +
      b.speeding.weighted +
      (b.rpm?.weighted ?? 0);
    expect(eco.score).toBeCloseTo(Math.round(sum * 100) / 100, 1);
  });
});

describe('EcoScoringEngine RPM-absent redistribution', () => {
  it('redistributes the rpm weight proportionally across the other four', () => {
    const w = effectiveWeights(false);
    expect(w.rpm).toBe(0);
    const divisor = 1 - ECO_WEIGHTS.rpm; // 0.95
    expect(w.fuel).toBeCloseTo(0.4 / divisor);
    expect(w.idling).toBeCloseTo(0.2 / divisor);
    expect(w.harsh).toBeCloseTo(0.2 / divisor);
    expect(w.speeding).toBeCloseTo(0.15 / divisor);
    expect(w.fuel + w.idling + w.harsh + w.speeding).toBeCloseTo(1);
  });

  it('omits the rpm component from the breakdown when absent', () => {
    const eco = computeEcoScore(metrics({ hasRpm: false }));
    expect(eco.breakdown.rpmIncluded).toBe(false);
    expect(eco.breakdown.rpm).toBeNull();
    // A perfect trip (all components 100) still scores 100 with redistributed weights.
    expect(eco.score).toBe(100);
  });

  it('produces the same score whether rpm=100 present or absent for an otherwise-perfect trip', () => {
    const withRpm = computeEcoScore(
      metrics({ hasRpm: true, rpmOverRevRatio: 0, rpmAvg: 1500, rpmPeak: 2000 })
    );
    const withoutRpm = computeEcoScore(metrics({ hasRpm: false }));
    expect(withRpm.score).toBe(withoutRpm.score);
  });
});

describe('EcoScoringEngine severity thresholds', () => {
  it('maps scores to Green/Yellow/Red', () => {
    expect(toSeverity(100)).toBe('Green');
    expect(toSeverity(80)).toBe('Green');
    expect(toSeverity(79.99)).toBe('Yellow');
    expect(toSeverity(60)).toBe('Yellow');
    expect(toSeverity(59.99)).toBe('Red');
    expect(toSeverity(0)).toBe('Red');
  });

  it('produces a Red score for a poor trip', () => {
    const eco = computeEcoScore(
      metrics({
        fuelConsumedLiters: 15, // 30 L/100km -> 0
        idleSec: 3600, // 100% idle -> 0
        harshAccelCount: 20, // many -> 0
        speedingExcessKmhSec: 20000, // avg 5.5 km/h over -> low-ish
      })
    );
    expect(eco.score).toBeLessThan(60);
    expect(eco.level).toBe('Red');
  });
});

describe('EcoScoringEngine null-safety', () => {
  it('handles a zero/empty-metrics trip without throwing', () => {
    const eco = computeEcoScore(
      metrics({
        distanceKm: 0,
        durationSec: 0,
        fuelConsumedLiters: null,
      })
    );
    expect(Number.isFinite(eco.score)).toBe(true);
    expect(eco.score).toBeGreaterThanOrEqual(0);
    expect(eco.score).toBeLessThanOrEqual(100);
  });
});
