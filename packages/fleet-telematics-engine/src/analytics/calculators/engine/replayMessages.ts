import type { NormalizedMessage } from '../../../ingest/index.js';
import type { TelemetryRow } from '../../../store/index.js';
import { toIsoUtc } from '../../../store/index.js';

/**
 * Stored telemetry rows back as the messages a calculator reads, for a replay
 * over a range. Only the stored columns survive: the raw provider fields are
 * not kept, so a replay reads what ingest normalized, not what it was sent.
 */
export function rowsToMessages(rows: TelemetryRow[]): NormalizedMessage[] {
  return rows.map((row) => ({
    ident: row.ident,
    // Zoned by ClickHouse, zoneless from Postgres; `toIsoUtc` reads both.
    timestamp: new Date(toIsoUtc(row.timestamp)),
    lat: row.lat,
    lon: row.lon,
    altitude: row.altitude,
    speed: row.speed,
    course: row.course,
    satellites: row.satellites,
    hdop: row.hdop,
    positionValid: true,
    ignition: row.ignition === 1,
    movement: null,
    gsmSignal: row.gsm_signal,
    batteryVoltage: row.battery_voltage,
    externalVoltage: row.external_voltage,
    fuelLevel: row.fuel_level,
    mileage: row.mileage,
    rawData: {},
  }));
}
