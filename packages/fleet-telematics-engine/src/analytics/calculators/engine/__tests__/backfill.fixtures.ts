import type { TelemetryRow } from '../../../../store/index.js';

function row(at: string, overrides: Partial<TelemetryRow> = {}): TelemetryRow {
  return {
    ident: 'dev-1',
    timestamp: at,
    lat: 59.33,
    lon: 18.06,
    speed: 50,
    course: 0,
    ignition: 1,
    fuel_level: 60,
    mileage: 1000,
    altitude: 0,
    satellites: 8,
    hdop: 1,
    gsm_signal: 20,
    battery_voltage: 4,
    external_voltage: 13,
    ...overrides,
  };
}

export const FROM = new Date('2026-08-26T10:00:00Z');
export const TO = new Date('2026-08-26T11:00:00Z');
// One row as Postgres returns it, zoneless, and one as ClickHouse does once
// the store has zoned it: the replay has to read both as the same UTC clock.
export const ROWS = [row('2026-08-26 10:00:00'), row('2026-08-26T10:30:00.000Z')];
