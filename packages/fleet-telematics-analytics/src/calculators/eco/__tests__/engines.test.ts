import { describe, expect, it } from 'vitest';
import { NEUTRAL_FUEL_SCORE, scoreFuelEfficiency } from '../FuelEfficiencyEngine.js';
import { scoreHarshEvents } from '../HarshEventsAnalyzer.js';
import { scoreIdling } from '../IdlingAnalyzer.js';
import { extractRpm, scoreRpm } from '../RpmAnalyzer.js';
import { scoreSpeeding } from '../SpeedingAnalyzer.js';

describe('FuelEfficiencyEngine', () => {
  it('returns neutral score when fuel data is missing', () => {
    const r = scoreFuelEfficiency({ distanceKm: 50, fuelConsumedLiters: null });
    expect(r.hasData).toBe(false);
    expect(r.score).toBe(NEUTRAL_FUEL_SCORE);
    expect(r.litersPer100Km).toBeNull();
  });

  it('returns neutral score for too-short trips', () => {
    const r = scoreFuelEfficiency({ distanceKm: 0.1, fuelConsumedLiters: 1 });
    expect(r.hasData).toBe(false);
    expect(r.score).toBe(NEUTRAL_FUEL_SCORE);
  });

  it('scores excellent consumption (<=5 L/100km) as 100', () => {
    // 2.5 L over 50 km = 5 L/100km
    const r = scoreFuelEfficiency({ distanceKm: 50, fuelConsumedLiters: 2.5 });
    expect(r.score).toBe(100);
    expect(r.litersPer100Km).toBe(5);
  });

  it('scores poor consumption (>=25 L/100km) as 0', () => {
    const r = scoreFuelEfficiency({ distanceKm: 10, fuelConsumedLiters: 3 }); // 30 L/100km
    expect(r.score).toBe(0);
  });

  it('scores mid consumption between 0 and 100', () => {
    // 15 L/100km -> halfway between 5 and 25 -> 50
    const r = scoreFuelEfficiency({ distanceKm: 100, fuelConsumedLiters: 15 });
    expect(r.score).toBe(50);
  });

  it('is null-safe against negative / non-finite inputs', () => {
    expect(scoreFuelEfficiency({ distanceKm: 50, fuelConsumedLiters: -5 }).hasData).toBe(false);
    expect(scoreFuelEfficiency({ distanceKm: NaN, fuelConsumedLiters: 5 }).hasData).toBe(false);
  });
});

describe('IdlingAnalyzer', () => {
  it('scores no idle as 100', () => {
    expect(scoreIdling({ idleSec: 0, durationSec: 1000 }).score).toBe(100);
  });

  it('scores up to 5% idle as 100', () => {
    expect(scoreIdling({ idleSec: 50, durationSec: 1000 }).score).toBe(100);
  });

  it('scores 50%+ idle as 0', () => {
    expect(scoreIdling({ idleSec: 600, durationSec: 1000 }).score).toBe(0);
  });

  it('returns neutral when duration is non-positive', () => {
    const r = scoreIdling({ idleSec: 100, durationSec: 0 });
    expect(r.score).toBe(100);
    expect(r.idleRatio).toBeNull();
  });

  it('clamps idle ratio to [0,1]', () => {
    const r = scoreIdling({ idleSec: 5000, durationSec: 1000 });
    expect(r.idleRatio).toBe(1);
    expect(r.score).toBe(0);
  });
});

describe('RpmAnalyzer', () => {
  it('returns null score when RPM telemetry is absent', () => {
    expect(scoreRpm({ overRevRatio: null, hasRpm: false }).score).toBeNull();
    expect(scoreRpm({ overRevRatio: 0.5, hasRpm: false }).score).toBeNull();
  });

  it('scores low over-rev as high', () => {
    expect(scoreRpm({ overRevRatio: 0.02, hasRpm: true }).score).toBe(100);
  });

  it('scores high over-rev as low', () => {
    expect(scoreRpm({ overRevRatio: 0.4, hasRpm: true }).score).toBe(0);
  });

  it('extractRpm probes common raw keys and is null-safe', () => {
    expect(extractRpm({ 'engine.rpm': 1800 })).toBe(1800);
    expect(extractRpm({ ti_engine_rpm: 2200 })).toBe(2200);
    expect(extractRpm({ rpm: 0 })).toBe(0);
    expect(extractRpm({})).toBeNull();
    expect(extractRpm(null)).toBeNull();
    expect(extractRpm(undefined)).toBeNull();
    expect(extractRpm({ 'engine.rpm': 'bad' })).toBeNull();
  });
});

describe('HarshEventsAnalyzer', () => {
  it('scores zero harsh events as 100', () => {
    const r = scoreHarshEvents({
      harshAccelCount: 0,
      harshBrakeCount: 0,
      harshCornerCount: 0,
      distanceKm: 50,
    });
    expect(r.score).toBe(100);
    expect(r.totalCount).toBe(0);
  });

  it('penalises harsh events per 100km', () => {
    // 10 events over 50 km = 20 per 100km -> score 0
    const r = scoreHarshEvents({
      harshAccelCount: 4,
      harshBrakeCount: 3,
      harshCornerCount: 3,
      distanceKm: 50,
    });
    expect(r.totalCount).toBe(10);
    expect(r.eventsPer100Km).toBe(20);
    expect(r.score).toBe(0);
  });

  it('uses raw-count penalty for short trips', () => {
    const r = scoreHarshEvents({
      harshAccelCount: 2,
      harshBrakeCount: 0,
      harshCornerCount: 0,
      distanceKm: 0.1,
    });
    expect(r.eventsPer100Km).toBeNull();
    expect(r.score).toBe(76); // 100 - 2*12
  });
});

describe('SpeedingAnalyzer', () => {
  it('scores no speeding as 100', () => {
    expect(scoreSpeeding({ speedingExcessKmhSec: 0, durationSec: 1000 }).score).toBe(100);
  });

  it('scores avg 15 km/h over limit as 0', () => {
    // 15 km/h excess * 1000 s = 15000 km/h*s over 1000 s -> avg 15
    const r = scoreSpeeding({ speedingExcessKmhSec: 15000, durationSec: 1000 });
    expect(r.avgExcessKmh).toBe(15);
    expect(r.score).toBe(0);
  });

  it('returns 100 when duration is non-positive', () => {
    expect(scoreSpeeding({ speedingExcessKmhSec: 5000, durationSec: 0 }).score).toBe(100);
  });
});
