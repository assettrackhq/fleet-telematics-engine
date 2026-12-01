import { validateLatitude, validateLongitude } from '../../normalizer/validators.js';
import type { NormalizedMessage } from '../../types.js';
import type { DeviceLookupKey, RawMessage } from '../types.js';
import { KNOTS_TO_KMH, METRES_TO_KM, type TraccarConfig } from './config.js';

/** One forwarded delivery: Traccar posts `{ position, device }` per position. */
interface TraccarEnvelope {
  position?: Record<string, unknown>;
  device?: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Both the envelope and a bare position object are accepted. */
function splitEnvelope(raw: RawMessage): {
  position: Record<string, unknown>;
  device: Record<string, unknown>;
  attributes: Record<string, unknown>;
} {
  const envelope = raw as TraccarEnvelope;
  const position = asRecord(envelope.position) ?? raw;
  const device = asRecord(envelope.device) ?? {};
  const attributes = asRecord(position.attributes) ?? {};
  return { position, device, attributes };
}

/**
 * Traccar devices are matched by IMEI only.
 *
 * Traccar's numeric `device.id` is a row id in *its* database, and the shared
 * device index keys `providerDeviceId` without scoping by provider — so
 * returning it would let a Traccar device with id 5 resolve to whichever
 * vehicle carries providerDeviceId "5" for another provider. The IMEI in
 * `device.uniqueId` is globally unambiguous, so we key on that alone.
 */
export function extractTraccarDeviceKey(raw: RawMessage): DeviceLookupKey {
  const { device } = splitEnvelope(raw);
  const uniqueId = device.uniqueId;
  return { ident: uniqueId != null ? String(uniqueId) : undefined };
}

export function normalizeTraccarMessage(
  raw: RawMessage,
  config: TraccarConfig
): NormalizedMessage | null {
  const { position, device, attributes } = splitEnvelope(raw);

  const timestamp = parseTime(position[config.timeSource] ?? position.fixTime);
  if (!timestamp) return null;

  const lat = validateLatitude(position.latitude);
  const lon = validateLongitude(position.longitude);
  const ident = device.uniqueId;

  return {
    ident: ident != null ? String(ident) : undefined,
    timestamp,
    serverTimestamp: parseTime(position.serverTime) ?? undefined,
    lat,
    lon,
    altitude: toNumber(position.altitude),
    speed: convertSpeed(position.speed, config),
    course: toNumber(position.course),
    satellites: toNumber(attributes.sat),
    hdop: toNumber(attributes.hdop),
    // Traccar's own `valid` flag reflects the fix quality the device reported;
    // an invalid fix still carries usable non-GPS sensor data, so it is kept
    // as a message with the position marked invalid rather than dropped.
    positionValid: position.valid === true && lat !== null && lon !== null,
    ignition: toBoolean(attributes.ignition),
    movement: toBoolean(attributes.motion),
    gsmSignal: toNumber(attributes.rssi),
    batteryVoltage: toNumber(attributes.battery),
    externalVoltage: toNumber(attributes.power),
    fuelLevel: toNumber(attributes.fuel ?? attributes.fuelLevel),
    mileage: metresToKm(attributes[config.mileageSource]),
    driverKey: toDriverKey(attributes.driverUniqueId),
    rawData: raw,
  };
}

/** Traccar serialises times as ISO strings; epoch millis are accepted too. */
function parseTime(value: unknown): Date | null {
  if (typeof value === 'number') {
    const fromEpoch = new Date(value);
    return Number.isNaN(fromEpoch.getTime()) ? null : fromEpoch;
  }
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function convertSpeed(value: unknown, config: TraccarConfig): number | null {
  const knots = toNumber(value);
  if (knots === null) return null;
  return config.speedUnit === 'kmh' ? knots : knots * KNOTS_TO_KMH;
}

function metresToKm(value: unknown): number | null {
  const metres = toNumber(value);
  return metres === null ? null : metres * METRES_TO_KM;
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toBoolean(value: unknown): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return null;
}

/** An absent iButton reads as 0 or an empty string; neither is a driver. */
function toDriverKey(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const key = String(value).trim();
  if (key === '' || /^0+$/.test(key)) return undefined;
  return key;
}
