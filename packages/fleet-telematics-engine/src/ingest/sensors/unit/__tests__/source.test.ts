import { describe, expect, it } from 'vitest';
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
});
