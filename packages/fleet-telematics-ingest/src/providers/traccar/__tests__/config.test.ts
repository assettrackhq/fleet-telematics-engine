import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACCAR_CONFIG, loadTraccarConfig } from '../config.js';

const NONE = { allowUnauthenticatedIngest: false };

describe('loadTraccarConfig', () => {
  it('defaults to a stock Traccar: fixTime, totalDistance, knots', () => {
    expect(loadTraccarConfig(NONE)).toEqual({
      timeSource: 'fixTime',
      mileageSource: 'totalDistance',
      speedUnit: 'knots',
    });
    expect(loadTraccarConfig(NONE)).toEqual(DEFAULT_TRACCAR_CONFIG);
  });

  it('reads each setting from the env', () => {
    const env = { timeSource: 'deviceTime', mileageSource: 'odometer', speedUnit: 'kmh' };

    expect(loadTraccarConfig({ allowUnauthenticatedIngest: false, ...env })).toEqual({
      timeSource: 'deviceTime',
      mileageSource: 'odometer',
      speedUnit: 'kmh',
    });
  });

  it(`treats an empty variable as unset, which is what compose \${VAR:-} passes`, () => {
    const env = { allowUnauthenticatedIngest: false, timeSource: '', mileageSource: '   ' };

    expect(loadTraccarConfig(env)).toEqual(DEFAULT_TRACCAR_CONFIG);
  });

  it('falls back per field, so one bad value cannot reset the others', () => {
    const env = { allowUnauthenticatedIngest: false, timeSource: 'nonsense', speedUnit: 'kmh' };

    expect(loadTraccarConfig(env)).toEqual({
      timeSource: 'fixTime',
      mileageSource: 'totalDistance',
      speedUnit: 'kmh',
    });
  });
});
