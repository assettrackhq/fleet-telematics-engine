import type { FlespiMessage, SensorConfig } from '../types.js';
import { getNestedValue } from './parsers.js';

/**
 * Common Flespi field paths that carry a driver identification key
 * (iButton / RFID / driver key), checked in priority order.
 */
const DEFAULT_DRIVER_KEY_SOURCES = [
  'ibutton.code',
  'ibutton',
  'rfid.code',
  'rfid',
  'driver.id',
  'driver.key',
  'dallas.key',
  'io.78', // Teltonika iButton (Dallas) IO
  'io.207', // common RFID/driver-id IO
] as const;

/**
 * Extract a driver identification key from a Flespi message.
 *
 * Defensive: ignores empty / zero / sentinel values (a Teltonika iButton IO
 * of 0 means "no key present"). An explicit `config.driverKey.source` takes
 * precedence over the default field probing.
 */
export function normalizeDriverKey(raw: FlespiMessage, config: SensorConfig): string | undefined {
  const own = config.driverKey?.source ? [config.driverKey.source] : DEFAULT_DRIVER_KEY_SOURCES;
  // The unit's later driver slots (#192): read when the first one is empty.
  const sources = [...own, ...(config.driverKey?.alsoFrom ?? [])];

  for (const source of sources) {
    const value = getNestedValue(raw, source);
    const key = coerceDriverKey(value);
    if (key) return key;
  }

  return undefined;
}

export function coerceDriverKey(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;

  if (typeof value === 'number') {
    // 0 is the "no iButton attached" sentinel on most trackers.
    if (!Number.isFinite(value) || value === 0) return undefined;
    return String(value);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || /^0+$/.test(trimmed)) return undefined;
    return trimmed;
  }

  return undefined;
}

export function normalizeIgnition(raw: FlespiMessage, config: SensorConfig): boolean | null {
  const ignitionConfig = config.ignition;
  if (!ignitionConfig) return null;

  const primary = readIgnitionFrom(raw, ignitionConfig);
  if (primary !== null) return primary;

  // The configured field is not in this message. That is not the same as the
  // engine being off, so try where the firmware moved it to before giving up.
  return ignitionConfig.fallback ? readIgnitionFrom(raw, ignitionConfig.fallback) : null;
}

function readIgnitionFrom(
  raw: FlespiMessage,
  from: { source: string; bit?: number; invert?: boolean }
): boolean | null {
  const value = getNestedValue(raw, from.source);
  if (value === null || value === undefined) {
    return null;
  }

  let ignition: boolean;
  if (typeof value === 'boolean') {
    ignition = value;
  } else if (typeof value === 'number') {
    // A bitmask says nothing by being non-zero: every other input raises it.
    ignition = from.bit === undefined ? value > 0 : ((value >>> from.bit) & 1) === 1;
  } else {
    return null;
  }

  return from.invert ? !ignition : ignition;
}
