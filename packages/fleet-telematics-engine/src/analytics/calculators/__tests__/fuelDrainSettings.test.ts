import { describe, expect, it } from 'vitest';
import { FuelCalculator } from '../FuelCalculator.js';
import { runFuel, Series } from './fuelSeries.js';

/**
 * Each drain setting of the fuel module (#114) against the default it
 * replaces: the same readings, one setting changed, a different answer.
 */
const drains = (series: Series, profile: Parameters<typeof runFuel>[2] = {}) =>
  runFuel(new FuelCalculator(), series.readings, profile).filter((e) => e.type === 'FUEL_DRAIN');

/** Four flat readings, then `steps` of 2 L every ten seconds — 0.2 L/s, a siphon. */
const siphon = (speed = 0, ignition = false, steps = 5) =>
  new Series(speed, ignition)
    .steady(100, 4)
    .ramp(100, 2, steps)
    .steady(100 - 2 * steps, 6);

describe('fuel drain settings', () => {
  it('enabled: off looks for nothing', () => {
    expect(drains(siphon())).toHaveLength(1);
    expect(drains(siphon(), { enabled: false })).toHaveLength(0);
  });

  it('minDrainLiters: a fall below the minimum is not a drain', () => {
    expect(drains(siphon())).toHaveLength(1);
    expect(drains(siphon(), { minDrainLiters: 12 })).toHaveLength(0);
  });

  it('maxDrainRateLps: faster than the limit is the sensor, not a pump', () => {
    expect(drains(siphon())).toHaveLength(1);
    expect(drains(siphon(), { maxDrainRateLps: 0.1 })).toHaveLength(0);
  });

  it('detectDrainWhileMoving: a fall under way counts only when asked', () => {
    expect(drains(siphon(20))).toHaveLength(0);
    expect(drains(siphon(20), { detectDrainWhileMoving: true })).toHaveLength(1);
  });

  it('movingSpeedKmh: what counts as under way', () => {
    expect(drains(siphon(8))).toHaveLength(0);
    expect(drains(siphon(8), { movingSpeedKmh: 10 })).toHaveLength(1);
  });

  it('drainIgnition: a unit can watch only one ignition state', () => {
    expect(drains(siphon(0, false), { drainIgnition: 'on' })).toHaveLength(0);
    expect(drains(siphon(0, true), { drainIgnition: 'on' })).toHaveLength(1);
    expect(drains(siphon(0, true), { drainIgnition: 'off' })).toHaveLength(0);
    expect(drains(siphon(0, false), { drainIgnition: 'off' })).toHaveLength(1);
  });

  it('drainTimeThresholdMs: a drop after a silence longer than this is not sudden', () => {
    const afterSilence = new Series().steady(100, 4).gap(360).levels(76);
    expect(drains(afterSilence)).toHaveLength(0);
    expect(drains(afterSilence, { drainTimeThresholdMs: 600_000 })).toHaveLength(1);
  });

  it('drainMergeMs: a second drain inside the window belongs to the first', () => {
    const twice = new Series()
      .steady(100, 4)
      .ramp(100, 2, 5)
      .steady(90, 30)
      .ramp(90, 2, 5)
      .steady(80, 6);
    expect(drains(twice)).toHaveLength(1);
    expect(drains(twice, { drainMergeMs: 60_000 })).toHaveLength(2);
  });
});
