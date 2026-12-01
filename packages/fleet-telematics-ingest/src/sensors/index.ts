import type { Value } from '../expressions/index.js';
import type { NormalizedMessage } from '../types.js';
import type { SensorDefinitions } from './definitions.js';
import { fromDefinition } from './resolve.js';

/**
 * What `$name` means.
 *
 * Three layers, in order, and the order is the whole design:
 *
 * 0. **The fleet's own definitions**, when it has any. A mapping that names
 *    `io_239` as `$doorFront` wins over everything below it, including a typed
 *    channel of the same name: an operator who writes `speed` into the mapping
 *    is correcting the normaliser on purpose, and having the correction
 *    silently ignored is worse than having it apply.
 * 1. **The typed channels.** Speed, ignition, fuel and the rest have been
 *    normalised by `SensorConfig` since long before this existed — unit
 *    conversion, calibration curves, inverted ignition. A selector reading
 *    `$speed` must get that value, not a raw field that happens to share a name.
 * 2. **The open set**, as the device sent it. This is where a door, a
 *    temperature or a PTO lives, under the name the provider uses.
 * 3. **Nothing.** An unknown sensor is null, never an error: a firmware that
 *    stops sending a field should make one expression false, not drop the
 *    message and every other calculator with it.
 *
 * Virtual sensors are expressions over the other three, so they resolve through
 * this same lookup rather than needing a layer of their own.
 */
const TYPED: Record<string, (message: NormalizedMessage) => Value> = {
  speed: (m) => m.speed ?? null,
  ignition: (m) => (m.ignition === null || m.ignition === undefined ? null : m.ignition),
  movement: (m) => (m.movement === null || m.movement === undefined ? null : m.movement),
  fuelLevel: (m) => m.fuelLevel ?? null,
  mileage: (m) => m.mileage ?? null,
  altitude: (m) => m.altitude ?? null,
  satellites: (m) => m.satellites ?? null,
  hdop: (m) => m.hdop ?? null,
  gsmSignal: (m) => m.gsmSignal ?? null,
  batteryVoltage: (m) => m.batteryVoltage ?? null,
  externalVoltage: (m) => m.externalVoltage ?? null,
  lat: (m) => m.lat ?? null,
  lon: (m) => m.lon ?? null,
  course: (m) => m.course ?? null,
};

/** Aliases, because a mapping written against a provider's docs uses its names. */
const ALIASES: Record<string, string> = {
  fuel: 'fuelLevel',
  fuel_level: 'fuelLevel',
  odometer: 'mileage',
  battery: 'batteryVoltage',
  power: 'externalVoltage',
  gsm: 'gsmSignal',
  latitude: 'lat',
  longitude: 'lon',
  heading: 'course',
  direction: 'course',
};

export interface SensorReader {
  /** The value now. Null when this vehicle does not report it. */
  read(name: string): Value;
  /** Every name this message can answer, for validating a calculator. */
  names(): string[];
}

export function sensorReader(
  message: NormalizedMessage,
  definitions?: SensorDefinitions,
  accumulators?: Record<string, number>
): SensorReader {
  const open = (message.rawData ?? {}) as Record<string, unknown>;

  // Names currently being resolved, so a virtual sensor that refers to itself —
  // directly or around a ring of three — reads null instead of exhausting the
  // stack and taking the fleet's ingestion down with it.
  const resolving = new Set<string>();

  const read = (name: string): Value => {
    const canonical = Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;

    const definition =
      definitions && Object.hasOwn(definitions, name) ? definitions[name] : undefined;
    if (definition) {
      if (resolving.has(name)) return null;
      resolving.add(name);
      try {
        return fromDefinition(definition, open, read);
      } finally {
        resolving.delete(name);
      }
    }

    // Above the typed channels, and `odometer` is why. It aliases to `mileage`,
    // which is the device's raw counter — the number that resets when a unit is
    // replaced. The accumulator is the one that only goes up, and it is what
    // anybody writing `$odometer` means.
    if (accumulators && Object.hasOwn(accumulators, name)) return accumulators[name];

    if (Object.hasOwn(TYPED, canonical)) return TYPED[canonical](message);

    const raw = Object.hasOwn(open, name) ? open[name] : undefined;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') return raw;
    return null;
  };

  return {
    read,
    names: () => [
      ...Object.keys(definitions ?? {}),
      ...Object.keys(accumulators ?? {}),
      ...Object.keys(TYPED).filter((key) => !Object.hasOwn(definitions ?? {}, key)),
      ...Object.keys(open).filter(
        (key) => !Object.hasOwn(TYPED, key) && !Object.hasOwn(definitions ?? {}, key)
      ),
    ],
  };
}

/**
 * Two messages, for `previous($sensor)`.
 *
 * The previous reader is null on the first message a vehicle ever sends, and
 * `previous()` is then null rather than the current value — a rate of change
 * computed against itself would read as zero, which is a plausible number and
 * therefore the worst kind of wrong.
 */
export function sensorContext(
  message: NormalizedMessage,
  previous?: NormalizedMessage | null,
  definitions?: SensorDefinitions,
  accumulators?: Record<string, number>
): { sensor: (name: string) => Value; previous: (name: string) => Value } {
  const current = sensorReader(message, definitions, accumulators);
  // Deliberately not given to the previous reader: an accumulator is a total as
  // of now, not as of the message before, and `previous($odometer)` returning
  // the same number would read as "it has not moved".
  const before = previous ? sensorReader(previous, definitions) : null;

  return {
    sensor: (name) => current.read(name),
    previous: (name) => (before ? before.read(name) : null),
  };
}
