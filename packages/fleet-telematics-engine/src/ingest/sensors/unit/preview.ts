import type { TelemetryMessage } from '../../../store/index.js';
import type { Value } from '../../expressions/index.js';
import { buildNormalizedMessage } from '../../normalizer/formatters.js';
import type { FlespiMessage } from '../../types.js';
import { firstPresent } from '../definitions.js';
import { sensorReader } from '../index.js';
import { CHANNEL_FIELDS, channelOf, compileSensors, sources } from './compile.js';
import { applyChannelRules } from './rules.js';
import type { SensorRow } from './types.js';

/**
 * A stored message as near to what the device sent as storage allows: the
 * open parameters as they were, the typed ones under the names Flespi sends
 * them by — already in the units ingest converted them to.
 */
export function storedAsRaw(message: TelemetryMessage): Record<string, unknown> {
  return {
    ...message.sensors,
    timestamp: Date.parse(message.timestamp) / 1000,
    'position.latitude': message.lat,
    'position.longitude': message.lon,
    'position.speed': message.speed,
    'position.direction': message.course,
    'position.altitude': message.altitude,
    'position.satellites': message.satellites,
    'engine.ignition.status': message.ignition === 1,
    'fuel.level': message.fuel_level,
    'vehicle.mileage': message.mileage,
    'battery.voltage': message.battery_voltage,
    'external.powersource.voltage': message.external_voltage,
  };
}

/**
 * The parameters `storedAsRaw` writes back from typed columns: stored after
 * ingest converted them, so what they hold is not what the device sent.
 */
const CONVERTED = new Set([
  'position.latitude',
  'position.longitude',
  'position.speed',
  'position.direction',
  'position.altitude',
  'position.satellites',
  'engine.ignition.status',
  'fuel.level',
  'vehicle.mileage',
  'battery.voltage',
  'external.powersource.voltage',
]);

export interface Reading {
  timestamp: string | null;
  value: Value | string;
  /** What the message carries at the sensor's parameter, before the sensor reads it. */
  raw: unknown;
  /** The message is a stored one and `raw` is a typed field already converted at ingest. */
  converted: boolean;
}

/**
 * What one sensor — saved or being edited — reads from a few messages, run
 * through the same resolver and normalizer ingest uses, beside the unit's
 * other sensors (a validator, a formula naming another sensor).
 */
export function previewSensor(
  others: SensorRow[],
  draft: SensorRow,
  messages: Record<string, unknown>[],
  fromStorage = false
): Reading[] {
  const rows = [...others.filter((row) => row.id !== draft.id), draft];
  const compiled = compileSensors(rows);
  const channel = channelOf(draft);
  const definition = compiled.definitions[draft.name];
  const paths = channel
    ? sources(draft)
    : definition && 'sources' in definition
      ? definition.sources
      : [];

  return messages.map((raw) => {
    const normalized = buildNormalizedMessage(raw as FlespiMessage, compiled.config);
    if (!normalized) return { timestamp: null, value: null, raw: null, converted: false };
    const at = paths.find((path) => firstPresent(raw, [path]) !== undefined);
    applyChannelRules(normalized, compiled.rules, compiled.definitions);
    const value = channel
      ? (normalized[CHANNEL_FIELDS[channel]] ?? null)
      : sensorReader(normalized, compiled.definitions).read(draft.name);
    return {
      timestamp: normalized.timestamp.toISOString(),
      value,
      raw: at === undefined ? null : firstPresent(raw, [at]),
      converted: fromStorage && at !== undefined && CONVERTED.has(at),
    };
  });
}
