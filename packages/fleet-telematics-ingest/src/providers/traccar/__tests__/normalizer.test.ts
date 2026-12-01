import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACCAR_CONFIG } from '../config.js';
import { normalizeTraccarMessage } from '../normalizer.js';
import { envelope } from './fixtures.js';

describe('normalizeTraccarMessage', () => {
  const config = DEFAULT_TRACCAR_CONFIG;

  it('converts speed from knots to km/h', () => {
    const result = normalizeTraccarMessage(envelope(), config);
    expect(result?.speed).toBeCloseTo(24.3 * 1.852, 6);
  });

  it('converts the odometer from metres to kilometres', () => {
    const result = normalizeTraccarMessage(envelope(), config);
    expect(result?.mileage).toBeCloseTo(148_320.567, 6);
  });

  it('leaves speed untouched when the gateway already reports km/h', () => {
    const result = normalizeTraccarMessage(envelope(), { ...config, speedUnit: 'kmh' });
    expect(result?.speed).toBe(24.3);
  });

  it('reads the odometer from the configured attribute', () => {
    const raw = envelope({ attributes: { odometer: 5000, totalDistance: 999_000 } });
    const fromOdometer = normalizeTraccarMessage(raw, { ...config, mileageSource: 'odometer' });
    expect(fromOdometer?.mileage).toBe(5);
  });

  it('uses fixTime by default and deviceTime when configured', () => {
    expect(normalizeTraccarMessage(envelope(), config)?.timestamp.toISOString()).toBe(
      '2026-08-13T09:14:20.000Z'
    );
    const byDeviceTime = normalizeTraccarMessage(envelope(), {
      ...config,
      timeSource: 'deviceTime',
    });
    expect(byDeviceTime?.timestamp.toISOString()).toBe('2026-08-13T09:14:22.000Z');
  });

  it('falls back to fixTime when the configured source is absent', () => {
    const raw = envelope({ deviceTime: undefined });
    const result = normalizeTraccarMessage(raw, { ...config, timeSource: 'deviceTime' });
    expect(result?.timestamp.toISOString()).toBe('2026-08-13T09:14:20.000Z');
  });

  it('maps the attributes Traccar names differently from Routly', () => {
    const result = normalizeTraccarMessage(envelope(), config);
    expect(result).toMatchObject({
      ident: '352093081452312',
      satellites: 11,
      hdop: 0.8,
      gsmSignal: 24,
      externalVoltage: 27.4,
      batteryVoltage: 4.1,
      fuelLevel: 182.5,
      ignition: true,
      movement: true,
      driverKey: '1122334455',
    });
  });

  it('reads fuelLevel when the device reports that instead of fuel', () => {
    const raw = envelope({ attributes: { fuelLevel: 64 } });
    expect(normalizeTraccarMessage(raw, config)?.fuelLevel).toBe(64);
  });

  it('treats an all-zero driver key as no driver', () => {
    const raw = envelope({ attributes: { driverUniqueId: '0000000' } });
    expect(normalizeTraccarMessage(raw, config)?.driverKey).toBeUndefined();
  });

  it('keeps a message with an invalid fix but marks the position invalid', () => {
    const raw = envelope({ valid: false });
    const result = normalizeTraccarMessage(raw, config);
    expect(result).not.toBeNull();
    expect(result?.positionValid).toBe(false);
    expect(result?.ignition).toBe(true);
  });

  it('rejects coordinates outside the valid range', () => {
    const raw = envelope({ latitude: 120, longitude: 500 });
    const result = normalizeTraccarMessage(raw, config);
    expect(result?.lat).toBeNull();
    expect(result?.lon).toBeNull();
    expect(result?.positionValid).toBe(false);
  });

  it('skips a message with no usable timestamp', () => {
    const raw = envelope({ fixTime: 'not-a-date', deviceTime: undefined });
    expect(normalizeTraccarMessage(raw, config)).toBeNull();
  });

  it('nulls absent sensors rather than defaulting them to zero', () => {
    const raw = envelope({ attributes: {} });
    expect(normalizeTraccarMessage(raw, config)).toMatchObject({
      satellites: null,
      ignition: null,
      movement: null,
      fuelLevel: null,
      mileage: null,
      driverKey: undefined,
    });
  });
});
