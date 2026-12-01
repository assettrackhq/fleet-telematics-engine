import type { NormalizedMessage } from './message.js';

/**
 * The channels the typed columns already hold.
 *
 * Everything here is stored in a column of its own, so repeating it in the open
 * map would double the storage and give two answers to the same question.
 */
const TYPED = new Set([
  'position.latitude',
  'position.longitude',
  'position.speed',
  'position.direction',
  'position.altitude',
  'position.satellites',
  'position.hdop',
  'position.valid',
  'engine.ignition.status',
  'fuel.level',
  'can.fuel.level',
  'vehicle.mileage',
  'can.vehicle.mileage',
  'gsm.signal.level',
  'battery.voltage',
  'external.powersource.voltage',
  'timestamp',
  'server.timestamp',
  'ident',
  'device.id',
  'device.name',
  'channel.id',
]);

/** Bounded so one malformed payload cannot bloat every row after it. */
const MAX_CHANNELS = 64;
const MAX_KEY_LENGTH = 64;

/**
 * The open half of a message: everything the device sent that no typed column
 * holds, as sensor name → number.
 *
 * Numbers only. A `Map(String, Float64)` in ClickHouse is what makes this
 * cheap — the keys are LowCardinality, so a fleet's few dozen sensor names are
 * stored once per part rather than once per row — and a value a selector cannot
 * compare is not worth the bytes. Booleans become 0 and 1 because that is what
 * the ignition column already does and what the expression language compares
 * against.
 *
 * Nested objects are flattened one level with a dot, which is how the providers
 * name their own fields (`can.fuel.level`), so a mapping written against the
 * device's documentation finds the name it expects.
 */
export function openSensors(message: NormalizedMessage): Record<string, number> {
  const out: Record<string, number> = {};
  collect(message.rawData ?? {}, '', out);
  return out;
}

function collect(source: unknown, prefix: string, out: Record<string, number>): void {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return;

  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_CHANNELS) return;

    const name = prefix ? `${prefix}.${key}` : key;
    if (TYPED.has(name) || name.length > MAX_KEY_LENGTH) continue;

    if (typeof value === 'number' && Number.isFinite(value)) {
      out[name] = value;
    } else if (typeof value === 'boolean') {
      out[name] = value ? 1 : 0;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      // One level only: a provider that nests deeper is describing structure
      // rather than a reading, and flattening it would produce names nobody
      // would write in a mapping.
      if (!prefix) collect(value, name, out);
    }
  }
}
