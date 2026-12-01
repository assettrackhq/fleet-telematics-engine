import { describe, expect, it } from 'vitest';
import { FuelCalculator } from '../FuelCalculator.js';
import { runFuel, Series } from './fuelSeries.js';

/**
 * Each fill setting of the fuel module (#114) against the default it replaces:
 * the same readings, one setting changed, a different answer.
 */
const fills = (series: Series, profile: Parameters<typeof runFuel>[2] = {}) =>
  runFuel(new FuelCalculator(), series.readings, profile).filter((e) => e.type === 'FUEL_FILL');

/** Four flat readings, then a step of `amount` held for six. */
const step = (amount: number, speed = 0) =>
  new Series(speed).steady(100, 4).steady(100 + amount, 6);

describe('fuel fill settings', () => {
  it('enabled: off looks for nothing', () => {
    expect(fills(step(30))).toHaveLength(1);
    expect(fills(step(30), { enabled: false })).toHaveLength(0);
  });

  it('minFillLiters: a rise below the minimum is not a fill', () => {
    expect(fills(step(8))).toHaveLength(1);
    expect(fills(step(8), { minFillLiters: 10 })).toHaveLength(0);
  });

  it('maxJumpLiters: a rise larger than a tank is a fault', () => {
    expect(fills(step(150))).toHaveLength(1);
    expect(fills(step(150), { maxJumpLiters: 40 })).toHaveLength(0);
  });

  it('noiseFilterLiters: a change under the filter is never looked at', () => {
    expect(fills(step(4), { minFillLiters: 3 })).toHaveLength(1);
    expect(fills(step(4), { minFillLiters: 3, noiseFilterLiters: 5 })).toHaveLength(0);
  });

  it('smoothingWindow: one reading alone counts when the window is one', () => {
    const spike = new Series().steady(100, 4).levels(106).steady(100, 4);
    expect(fills(spike)).toHaveLength(0);
    expect(fills(spike, { smoothingWindow: 1 })).toHaveLength(1);
  });

  it('ignoreFillWhileMoving: a rise under way is not a fill', () => {
    expect(fills(step(30, 20))).toHaveLength(1);
    expect(fills(step(30, 20), { ignoreFillWhileMoving: true })).toHaveLength(0);
  });

  it('fillMergeMs: a second fill inside the window belongs to the first', () => {
    const twice = new Series()
      .steady(100, 4)
      .ramp(100, -2, 5)
      .steady(110, 30)
      .ramp(110, -2, 5)
      .steady(120, 6);
    expect(fills(twice)).toHaveLength(1);
    expect(fills(twice, { fillMergeMs: 60_000 })).toHaveLength(2);
  });

  it('fillSettleMs: a fill in two steps is reported once, for the whole amount', () => {
    const inSteps = new Series().steady(100, 4).steady(108, 3).steady(116, 15);
    const atOnce = fills(inSteps);
    expect(atOnce).toHaveLength(1);
    expect(atOnce[0].data.fillAmount).toBe(5.3);

    const settled = fills(inSteps, { fillSettleMs: 120_000 });
    expect(settled).toHaveLength(1);
    expect(settled[0].data.fillAmount).toBe(16);
    // Dated when the fill began, not when it was confirmed.
    expect(settled[0].timestamp).toEqual(atOnce[0].timestamp);
    expect(settled[0].data.settledAfterMs).toBeGreaterThanOrEqual(120_000);
  });
});
