import { describe, expect, it } from 'vitest';
import { DEFAULT_SENSOR_CONFIG, TRACKER_PRESETS } from '../../../constants/trackerPresets.js';
import { resolveUnitSensors } from '../resolve.js';

/** An owned list, even empty, replaces the shared mapping. */
describe('unit sensor source', () => {
  const device = { deviceType: { protocol: 'teltonika' } };
  it('an own, empty list reads nothing rather than the mapping', () => {
    const resolved = resolveUnitSensors({ device, ownSensors: true, sensors: [] });
    expect(resolved.fromSensors).toBe(true);
    expect(resolved.config).toEqual({ trackerType: 'teltonika' });
    expect(resolved.definitions).toEqual({});
  });
  it('a unit without an owned list reads its linked tracker preset', () => {
    expect(resolveUnitSensors({ device, ownSensors: false, sensors: [] })).toMatchObject({
      fromSensors: false,
      config: TRACKER_PRESETS.teltonika,
    });
  });
  it('a unit without a tracker family reads the default preset', () => {
    expect(resolveUnitSensors({ sensors: [] }).config).toEqual(DEFAULT_SENSOR_CONFIG);
  });
});
