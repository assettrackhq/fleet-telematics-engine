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
   * Bits are counted from 1 and read with arithmetic rather than `>>`, which
   * would cut the value to 32 bits; anything up to 2^53 works.
   */
  bit: ([value, n]) => {
    const x = int(value);
    const at = width(n);
    return x === null || at === null ? null : mod(Math.floor(x / 2 ** (at - 1)), 2);
  },
  bits: ([value, from, count]) => {
    const x = int(value);
    const at = width(from);
    const size = width(count);
    if (x === null || at === null || size === null) return null;
    return mod(Math.floor(x / 2 ** (at - 1)), 2 ** size);
  },
  /** Two's complement of the lowest `bits` bits: `signed(65535, 16)` is -1. */
  signed: ([value, bits]) => {
    const x = int(value);
    const size = width(bits);
    if (x === null || size === null) return null;
    const low = mod(x, 2 ** size);
    return low >= 2 ** (size - 1) ? low - 2 ** size : low;
  },
  /** `from` counts from 0; without `count`, to the end. */
  substr: ([text, from, count]) => {
    if (typeof text !== 'string' || !natural(from)) return null;
    if (count === undefined) return text.slice(from);
    return natural(count) ? text.slice(from, from + count) : null;
  },
  len: ([text]) => (typeof text === 'string' ? text.length : null),
  lower: ([text]) => (typeof text === 'string' ? text.toLowerCase() : null),
  upper: ([text]) => (typeof text === 'string' ? text.toUpperCase() : null),
  ltrim: ([text, chars]) => trim(text, chars, 'start'),
  rtrim: ([text, chars]) => trim(text, chars, 'end'),
  lfill: ([text, size, fill = '0']) =>
    typeof text === 'string' && natural(size) && typeof fill === 'string' && fill !== ''
      ? text.padStart(size, fill)
      : null,
  /** Base 10, strictly: `dec('0x10')` and `dec('12abc')` are null, not 16 and 12. */
  dec: ([value]) => {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string' || !/^\s*[+-]?\d+(\.\d+)?\s*$/.test(value)) return null;
    return Number(value);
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

const int = (value: Value): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

/** A bit position or a bit count: 1 to 53, the integers a double holds exactly. */
const width = (value: Value): number | null => {
  const n = int(value);
  return n !== null && n >= 1 && n <= 53 ? n : null;
};

const natural = (value: Value | undefined): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** Always non-negative, so a negative integer reads as its two's complement bits. */
// Not `((a % b) + b) % b`: at b = 2^53 the sum leaves the integers a double holds.
const mod = (a: number, b: number): number => {
  const r = a % b;
  return r < 0 ? r + b : r;
};

function trim(text: Value, chars: Value | undefined, side: 'start' | 'end'): Value {
  if (typeof text !== 'string') return null;
  if (chars === undefined) return side === 'start' ? text.trimStart() : text.trimEnd();
  if (typeof chars !== 'string') return null;
  let start = 0;
  let end = text.length;
  if (side === 'start') while (start < end && chars.includes(text[start])) start += 1;
  else while (end > start && chars.includes(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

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
