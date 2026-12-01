import { describe, expect, it } from 'vitest';
import { DEFAULT_FUEL_PROFILE, effectiveFuelProfile } from '../fuelProfile.js';
import { LAYER_SCHEMAS } from '../schemas.js';

describe('fuel profile', () => {
  it('keeps an unpowered unit off whatever a layer says', () => {
    expect(effectiveFuelProfile(DEFAULT_FUEL_PROFILE, 'UNPOWERED').enabled).toBe(false);
    expect(effectiveFuelProfile(undefined, 'POWERED').enabled).toBe(true);
    const off = { ...DEFAULT_FUEL_PROFILE, enabled: false };
    expect(effectiveFuelProfile(off, 'POWERED').enabled).toBe(false);
  });

  it('refuses a month that is not one, a method that does not exist and an empty window', () => {
    expect(LAYER_SCHEMAS.fuel.safeParse({ seasonalMonths: [13] }).success).toBe(false);
    expect(LAYER_SCHEMAS.fuel.safeParse({ consumptionMethod: 'guess' }).success).toBe(false);
    expect(LAYER_SCHEMAS.fuel.safeParse({ smoothingWindow: 0 }).success).toBe(false);
    expect(
      LAYER_SCHEMAS.fuel.safeParse({ consumptionMethod: 'rate', normLPer100Km: 32 }).success
    ).toBe(true);
  });
});
