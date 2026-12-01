import type { Value } from './evaluate.js';

type Fn = (args: Value[]) => Value;

const num = (value: Value): number | null => (typeof value === 'number' ? value : null);

/** Available wherever an expression can be written. */
const COMMON: Record<string, Fn> = {
  if: ([condition, whenTrue, whenFalse]) =>
    condition === true || (typeof condition === 'number' && condition !== 0)
      ? (whenTrue ?? null)
      : (whenFalse ?? null),
  not: ([value]) => !(value === true || (typeof value === 'number' && value !== 0)),
  abs: ([value]) => (num(value) === null ? null : Math.abs(value as number)),
  round: ([value, places]) => {
    const n = num(value);
    if (n === null) return null;
    const factor = 10 ** (num(places) ?? 0);
    return Math.round(n * factor) / factor;
  },
  min: (args) => reduceNumbers(args, Math.min),
  max: (args) => reduceNumbers(args, Math.max),
};

/**
 * Selector and counter context: what a calculator definition may say.
 *
 * No strings beyond equality, no bitwise, no time functions — schedules are the
 * datetime selector's job, and a rule that reimplements one in an expression is
 * a rule whose schedule the engine cannot see or index.
 */
export const SELECTOR_FUNCTIONS: Record<string, Fn> = {
  ...COMMON,
  /**
   * Distance between two coordinate pairs, in metres. Haversine, the same
   * formula the geofence check uses, so a rule and a zone agree about where the
   * boundary is.
   */
  distance: ([lat1, lon1, lat2, lon2]) => {
    const values = [lat1, lon1, lat2, lon2].map(num);
    if (values.some((value) => value === null)) return null;
    const [a, b, c, d] = values as number[];
    const R = 6371000;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const dLat = toRad(c - a);
    const dLon = toRad(d - b);
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  },
  /** Distance covered since the interval opened, in kilometres. */
  mileage: ([travelled]) => num(travelled),
};

/**
 * Mapping context: decoding a device's own fields into sensors.
 *
 * Wider than the selector set on purpose — this is where a protocol's raw bytes
 * are picked apart, and that genuinely needs bit masks and hex.
 */
export const MAPPING_FUNCTIONS: Record<string, Fn> = {
  ...COMMON,
  hex: ([value]) => {
    if (typeof value === 'string') {
      const parsed = parseInt(value, 16);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return num(value) === null ? null : Number(value);
  },
  /**
   * A path into a JSON payload, dot-separated. The device decides the shape, so
   * a missing branch is null rather than an error — a firmware that stops
   * sending a field should not break every other sensor in the mapping.
   */
  json: ([source, path]) => {
    if (typeof path !== 'string') return null;
    let current: unknown = typeof source === 'string' ? safeParse(source) : source;
    for (const segment of path.split('.')) {
      if (current === null || typeof current !== 'object') return null;
      current = (current as Record<string, unknown>)[segment];
    }
    return isValue(current) ? current : null;
  },
};

function reduceNumbers(args: Value[], pick: (a: number, b: number) => number): Value {
  const numbers = args.map(num).filter((value): value is number => value !== null);
  return numbers.length === 0 ? null : numbers.reduce(pick);
}

function safeParse(input: string): unknown {
  try {
    return JSON.parse(input);
  } catch {
    return null;
  }
}

function isValue(input: unknown): input is Value {
  return (
    input === null ||
    typeof input === 'number' ||
    typeof input === 'string' ||
    typeof input === 'boolean'
  );
}
