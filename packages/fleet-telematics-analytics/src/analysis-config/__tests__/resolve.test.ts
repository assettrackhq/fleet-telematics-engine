import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIP_PROFILE } from '../defaults.js';
import type { ProfileLayer } from '../resolve.js';
import { resolveProfile } from '../resolve.js';
import { LAYER_SCHEMAS, RESOLVED_SCHEMAS } from '../schemas.js';

describe('resolveProfile', () => {
  it('returns the shipped defaults when nothing is configured', () => {
    expect(resolveProfile('trip', []).config).toEqual(DEFAULT_TRIP_PROFILE);
  });

  it('treats a layer as a diff, not a snapshot', () => {
    const { config } = resolveProfile('trip', [
      { scope: 'ORGANIZATION', config: { idleTimeoutMs: 900_000 } },
    ]);

    expect(config.idleTimeoutMs).toBe(900_000);
    // Everything the layer did not mention still comes from the defaults. If a
    // layer were stored as a full snapshot, changing a default would silently
    // fail to reach anyone who had ever opened the settings.
    expect(config.speedThreshold).toBe(DEFAULT_TRIP_PROFILE.speedThreshold);
    expect(config.minTripDistanceKm).toBe(DEFAULT_TRIP_PROFILE.minTripDistanceKm);
  });

  it('lets the nearer scope win regardless of the order given', () => {
    const layers: ProfileLayer[] = [
      { scope: 'VEHICLE', config: { speedThreshold: 9 } },
      { scope: 'SYSTEM', config: { speedThreshold: 1 } },
      { scope: 'ORGANIZATION', config: { speedThreshold: 5 } },
    ];

    expect(resolveProfile('trip', layers).config.speedThreshold).toBe(9);
    expect(resolveProfile('trip', [...layers].reverse()).config.speedThreshold).toBe(9);
  });

  it('applies a distant ancestor group before the vehicle own group', () => {
    // A mixed operator: the organisation runs dry vans, one subtree is
    // refrigerated, and the reefers idle by design.
    const { config } = resolveProfile('trip', [
      { scope: 'ORGANIZATION', config: { idleTimeoutMs: 600_000 } },
      { scope: 'GROUP', depth: 2, config: { idleTimeoutMs: 1_200_000 } },
      { scope: 'GROUP', depth: 0, config: { idleTimeoutMs: 3_600_000 } },
    ]);

    expect(config.idleTimeoutMs).toBe(3_600_000);
  });

  it('records which layers produced the result, nearest last', () => {
    const { appliedLayerIds } = resolveProfile('trip', [
      { scope: 'VEHICLE', id: 'veh', config: {} },
      { scope: 'ORGANIZATION', id: 'org', config: {} },
      { scope: 'GROUP', depth: 1, id: 'grandparent', config: {} },
      { scope: 'GROUP', depth: 0, id: 'group', config: {} },
    ]);

    expect(appliedLayerIds).toEqual(['org', 'grandparent', 'group', 'veh']);
  });

  it('ignores an undefined override rather than wiping the inherited value', () => {
    const { config } = resolveProfile('trip', [
      { scope: 'ORGANIZATION', config: { speedThreshold: undefined } },
    ]);

    expect(config.speedThreshold).toBe(DEFAULT_TRIP_PROFILE.speedThreshold);
  });

  it('merges nested groups without dropping their siblings', () => {
    const { config } = resolveProfile('scoring', [
      { scope: 'ORGANIZATION', config: { idling: { poorRatio: 0.9 } } },
    ]);

    expect(config.idling.poorRatio).toBe(0.9);
    expect(config.idling.goodRatio).toBe(0.05);
  });
});

describe('profile validation', () => {
  it('accepts a partial layer', () => {
    // The layer schemas must not carry the cross-field refinements of the
    // resolved schema: a layer setting one bound cannot know the other.
    expect(LAYER_SCHEMAS.trip.safeParse({ idleTimeoutMs: 900_000 }).success).toBe(true);
    expect(LAYER_SCHEMAS.scoring.safeParse({ minScoredDistanceKm: 2 }).success).toBe(true);
  });

  it('rejects weights that do not sum to one', () => {
    const weights = { fuel: 0.5, idling: 0.2, harsh: 0.2, speeding: 0.15, rpm: 0.05 };
    expect(LAYER_SCHEMAS.scoring.safeParse({ weights }).success).toBe(false);
    expect(
      LAYER_SCHEMAS.scoring.safeParse({
        weights: { ...weights, fuel: 0.4 },
      }).success
    ).toBe(true);
  });

  it('rejects a good band that is worse than the poor band', () => {
    expect(
      LAYER_SCHEMAS.scoring.safeParse({ idling: { goodRatio: 0.6, poorRatio: 0.5 } }).success
    ).toBe(false);
  });

  it('rejects a drain rate no pump could reach', () => {
    // 21 L/s was a swinging float reported as theft; see FuelCalculator.
    expect(LAYER_SCHEMAS.fuel.safeParse({ maxDrainRateLps: 21 }).success).toBe(false);
  });

  it('accepts every shipped default', () => {
    for (const [kind, schema] of Object.entries(RESOLVED_SCHEMAS)) {
      const resolved = resolveProfile(kind as keyof typeof RESOLVED_SCHEMAS, []);
      const result = schema.safeParse(resolved.config);
      expect(result.success, `${kind}: ${JSON.stringify(result.error?.issues)}`).toBe(true);
    }
  });
});
