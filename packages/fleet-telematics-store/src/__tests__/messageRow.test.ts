import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../message.js';
import { messageToCamelRow, messageToRow, normalizeCourse, normalizeSpeed } from '../messageRow.js';

/**
 * These are the ClickHouse column widths, checked from the JavaScript side.
 *
 * A value a column cannot hold does not become a wrong row — it fails the
 * insert, and the provider redelivers the batch it failed on for ever. So the
 * assertions below are about ingestion staying alive, not about precision.
 */

const message = (overrides: Partial<NormalizedMessage> = {}): NormalizedMessage => ({
  ident: 'tracker-1',
  timestamp: new Date('2026-09-21T10:00:00.000Z'),
  lat: 59.33,
  lon: 18.06,
  altitude: 12,
  speed: 50,
  course: 90,
  satellites: 9,
  hdop: 0.8,
  positionValid: true,
  ignition: true,
  movement: true,
  gsmSignal: 24,
  batteryVoltage: 4.1,
  externalVoltage: 12.6,
  fuelLevel: 45,
  mileage: 120_000,
  rawData: {},
  ...overrides,
});

describe('normalizeSpeed', () => {
  it('clamps to what `speed UInt8` holds', () => {
    // This used to clamp at 500, which UInt8 refuses just as it refuses 300.
    expect(normalizeSpeed(300)).toBe(255);
    expect(normalizeSpeed(500)).toBe(255);
    expect(normalizeSpeed(Number.MAX_SAFE_INTEGER)).toBe(255);
  });

  it('floors a negative reading rather than passing the sign through', () => {
    expect(normalizeSpeed(-1)).toBe(0);
  });

  it('treats a non-number as no reading', () => {
    expect(normalizeSpeed(Number.NaN)).toBe(0);
    // Infinity is not a large reading, it is the absence of one.
    expect(normalizeSpeed(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeSpeed(null)).toBe(0);
    expect(normalizeSpeed(undefined)).toBe(0);
  });

  it('leaves an ordinary reading alone', () => {
    expect(normalizeSpeed(87.4)).toBe(87);
  });
});

describe('normalizeCourse', () => {
  it('wraps a negative bearing to the positive one it means', () => {
    // `% 360` alone returned -10, which `course UInt16` refuses.
    expect(normalizeCourse(-10)).toBe(350);
    expect(normalizeCourse(-370)).toBe(350);
  });

  it('wraps past a full turn', () => {
    expect(normalizeCourse(450)).toBe(90);
    expect(normalizeCourse(360)).toBe(0);
  });

  it('treats a non-number as no bearing', () => {
    expect(normalizeCourse(Number.NaN)).toBe(0);
    expect(normalizeCourse(null)).toBe(0);
  });
});

describe('row mapping', () => {
  it('keeps every unsigned column inside its width', () => {
    const row = messageToRow(message({ speed: 300, course: -10, satellites: -4, gsmSignal: 4000 }));

    expect(row.speed).toBe(255);
    expect(row.course).toBe(350);
    expect(row.satellites).toBe(0);
    expect(row.gsm_signal).toBe(255);
  });

  it('never emits NaN into a float column', () => {
    const row = messageToRow(
      message({ lat: Number.NaN, fuelLevel: Number.NaN, mileage: Number.NaN })
    );

    expect(row.lat).toBe(0);
    // NaN is not a reading, so an optional column is left unknown rather than 0.
    expect(row.fuel_level).toBeNull();
    expect(row.mileage).toBeNull();
  });

  it('keeps a measurement the tracker did not send unknown, not zero', () => {
    const row = messageToRow(
      message({
        fuelLevel: null,
        mileage: null,
        altitude: null,
        satellites: null,
        hdop: null,
        gsmSignal: null,
        batteryVoltage: null,
        externalVoltage: null,
      } as never)
    );

    for (const column of [
      'fuel_level',
      'mileage',
      'altitude',
      'satellites',
      'hdop',
      'gsm_signal',
      'battery_voltage',
      'external_voltage',
    ]) {
      expect(row[column]).toBeNull();
    }
    expect(messageToRow(message({ fuelLevel: 0 })).fuel_level).toBe(0);
  });

  it('writes the same values to both backends', () => {
    // The two backends answer the same questions or they are not two backends.
    const source = message({ speed: 300, course: -10, satellites: -4, gsmSignal: 4000 });
    const clickhouse = messageToRow(source);
    const postgres = messageToCamelRow(source);

    expect(postgres.speed).toBe(clickhouse.speed);
    expect(postgres.course).toBe(clickhouse.course);
    expect(postgres.satellites).toBe(clickhouse.satellites);
    expect(postgres.gsmSignal).toBe(clickhouse.gsm_signal);
  });
});
