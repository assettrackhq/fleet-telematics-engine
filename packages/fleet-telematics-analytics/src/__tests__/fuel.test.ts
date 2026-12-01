import { describe, expect, it } from 'vitest';
import { fuelConsumed, openingLevels } from '../fuel.js';

describe('fuelConsumed', () => {
  it('is the level lost plus what was put in', () => {
    expect(fuelConsumed({ opening: 80, closing: 30, refilled: 0 })).toBe(50);
    expect(fuelConsumed({ opening: 30, closing: 70, refilled: 60 })).toBe(20);
  });

  it('is never negative', () => {
    expect(fuelConsumed({ opening: 20, closing: 90, refilled: 40 })).toBe(0);
  });
});

describe('openingLevels', () => {
  it('opens each bucket where the previous one closed', () => {
    expect(
      openingLevels([
        { first_fuel: 90, last_fuel: 70 },
        { first_fuel: 68, last_fuel: 50 },
        { first_fuel: 49, last_fuel: 40 },
      ])
    ).toEqual([90, 70, 50]);
  });

  it('is empty for no buckets', () => {
    expect(openingLevels([])).toEqual([]);
  });
});
