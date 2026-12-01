import type { FlespiMessage, NormalizedMessage, SensorConfig } from '../types.js';
import { normalizeFuel } from './fuel.js';
import { normalizeMovement } from './parsers.js';
import {
  normalizeDriverKey,
  normalizeIgnition,
  normalizeMileage,
  normalizeSpeed,
  normalizeVoltage,
} from './transformers.js';
import {
  isNullIsland,
  normalizeTimestamp,
  validateLatitude,
  validateLongitude,
} from './validators.js';

export function buildNormalizedMessage(
  raw: FlespiMessage,
  config: SensorConfig,
  deviceId?: string,
  ident?: string
): NormalizedMessage | null {
  const timestamp = normalizeTimestamp(raw.timestamp);

  if (!timestamp) {
    return null;
  }

  let lat = validateLatitude(raw['position.latitude']);
  let lon = validateLongitude(raw['position.longitude']);

  if (isNullIsland(lat, lon)) {
    lat = null;
    lon = null;
  }

  return {
    deviceId,
    ident,
    timestamp,
    serverTimestamp: raw['server.timestamp'] ? new Date(raw['server.timestamp'] * 1000) : undefined,
    lat,
    lon,
    altitude: raw['position.altitude'] ?? null,
    speed: normalizeSpeed(raw, config),
    course: raw['position.direction'] ?? null,
    satellites: raw['position.satellites'] ?? null,
    hdop: raw['position.hdop'] ?? null,
    positionValid: raw['position.valid'] ?? (lat !== null && lon !== null),
    ignition: normalizeIgnition(raw, config),
    movement: normalizeMovement(raw['movement.status']),
    gsmSignal: raw['gsm.signal.level'] ?? null,
    batteryVoltage: normalizeVoltage(raw, config, 'battery'),
    externalVoltage: normalizeVoltage(raw, config, 'external'),
    fuelLevel: normalizeFuel(raw, config),
    mileage: normalizeMileage(raw, config),
    driverKey: normalizeDriverKey(raw, config),
    rawData: raw,
  };
}
