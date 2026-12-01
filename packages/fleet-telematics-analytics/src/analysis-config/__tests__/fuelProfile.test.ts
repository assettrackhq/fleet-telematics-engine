import { describe, expect, it } from 'vitest';
import { DEFAULT_FUEL_PROFILE, effectiveFuelProfile } from '../fuelProfile.js';
import { resolveProfile } from '../resolve.js';
import { LAYER_SCHEMAS } from '../schemas.js';

describe('fuel profile', () => {
  it('ships the thresholds FuelCalculator ran on before it was configurable', () => {
    expect(DEFAULT_FUEL_PROFILE).toMatchObject({
      enabled: true,
      levelSensors: [],
      minFillLiters: 5,
      minDrainLiters: 5,
      drainTimeThresholdMs: 300_000,
      noiseFilterLiters: 2,
      maxJumpLiters: 200,
      maxDrainRateLps: 1,
      movingSpeedKmh: 5,
      fillMergeMs: 600_000,
      drainMergeMs: 600_000,
      smoothingWindow: 3,
      fillSettleMs: 0,
      ignoreFillWhileMoving: false,
      detectDrainWhileMoving: false,
      drainIgnition: 'any',
      consumptionMethod: 'sensor',
    });
  });

  it('lets a vehicle change one threshold and inherit the rest from its fleet', () => {
    const { config } = resolveProfile('fuel', [
      { scope: 'ORGANIZATION', config: { minDrainLiters: 10 } },
      { scope: 'VEHICLE', config: { minFillLiters: 20, levelSensors: ['s1', 's2'] } },
    ]);
    expect(config.minDrainLiters).toBe(10);
    expect(config.minFillLiters).toBe(20);
    expect(config.levelSensors).toEqual(['s1', 's2']);
    expect(config.maxDrainRateLps).toBe(1);
  });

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
