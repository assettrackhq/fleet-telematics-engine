import type { SeriesColumn } from './index.js';
import { calibrationPoints, type StatReading, type StatWindow } from './intervalStats.js';
import { seriesColumn } from './series.js';

/**
 * A `StatReading` as SQL, for either backend.
 *
 * Most of what a sensor does to a message is arithmetic and CASE, which
 * ClickHouse and Postgres spell the same; the dialect supplies the four
 * things they do not — parameters, a typed column as a float, a number out of
 * the open map, a bit test. Text (sensor keys, idents) always travels as a
 * parameter; numbers are inlined only after the finite check below, so no
 * value from a sensor row reaches the query as anything but a number.
 */
export interface StatDialect {
  /** A placeholder bound to a text value. */
  text(value: string): string;
  /** A placeholder bound to an instant. */
  instant(value: Date): string;
  /** A typed column as a nullable float. */
  column(column: string): string;
  /** The open map's number under a key placeholder, NULL when absent. */
  mapNumber(key: string): string;
  /** Whether bit `bit` of a raw reading is set. */
  bitOn(raw: string, bit: number): string;
  /** A value as the one float type every branch of the union shares. */
  float(value: string): string;
  /** Appended to each window's inner select, after its filter. */
  tail: string;
}

function num(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`Not a finite number: ${value}`);
  return `(${value})`;
}

function rawOf(reading: Omit<StatReading, 'validator'>, d: StatDialect): string {
  if ('column' in reading.source)
    return d.column(seriesColumn(reading.source.column as SeriesColumn));
  const keys = reading.source.sensors.map((key) => d.mapNumber(d.text(key)));
  if (keys.length === 0) return 'NULL';
  return keys.length === 1 ? keys[0] : `coalesce(${keys.join(', ')})`;
}

/** Clamped at both ends, interpolated between: `definitions.ts#calibrate` in SQL. */
function calibrated(scaled: string, reading: Omit<StatReading, 'validator'>): string {
  const points = calibrationPoints(reading);
  if (points.length === 0) return scaled;
  const branches = [`WHEN ${scaled} <= ${num(points[0].raw)} THEN ${num(points[0].value)}`];
  for (let i = 1; i < points.length; i += 1) {
    const low = points[i - 1];
    const high = points[i];
    const span = high.raw - low.raw;
    // Two points at one raw reading: no slope, and never reached past the first.
    if (span === 0) continue;
    const slope = (high.value - low.value) / span;
    branches.push(
      `WHEN ${scaled} <= ${num(high.raw)} THEN ${num(low.value)} + (${scaled} - ${num(low.raw)}) * ${num(slope)}`
    );
  }
  return `CASE ${branches.join(' ')} ELSE ${num(points[points.length - 1].value)} END`;
}

/** The value of a reading whose raw column is `r`, not yet checked. */
function valueOf(reading: Omit<StatReading, 'validator'>, r: string, d: StatDialect): string {
  if (reading.kind === 'digital') {
    const set = reading.bit === undefined ? `${r} <> 0` : d.bitOn(r, reading.bit);
    const on = reading.invert ? `NOT (${set})` : set;
    return `CASE WHEN ${on} THEN 1.0 ELSE 0.0 END`;
  }
  return calibrated(`(${r} * ${num(reading.scale)} + ${num(reading.offset)})`, reading);
}

/**
 * The value with its checks, as a sensor resolver
 * applies them: raw bounds, then a validator that must read on, then the
 * value range (measurements only — an on/off reading has no range).
 */
function checkedValue(
  reading: Omit<StatReading, 'validator'>,
  r: string,
  d: StatDialect,
  validatorOff?: string
): string {
  const off = [`${r} IS NULL`];
  if (reading.lower !== undefined) off.push(`${r} < ${num(reading.lower)}`);
  if (reading.upper !== undefined) off.push(`${r} > ${num(reading.upper)}`);
  if (validatorOff) off.push(validatorOff);
  const value = valueOf(reading, r, d);
  const outOfRange: string[] = [];
  if (reading.kind === 'measurement') {
    if (reading.min !== undefined) outOfRange.push(`${value} < ${num(reading.min)}`);
    if (reading.max !== undefined) outOfRange.push(`${value} > ${num(reading.max)}`);
  }
  const range = outOfRange.map((condition) => `WHEN ${condition} THEN NULL`).join(' ');
  return `CASE WHEN ${off.join(' OR ')} THEN NULL ${range} ELSE ${value} END`;
}

/**
 * One window as a branch of the union: its key, each message's timestamp and
 * the sensor's value in it. The raw readings are taken in an inner select so
 * the value expression reads a column instead of repeating the map lookup.
 */
export function windowBranch(window: StatWindow, index: number, d: StatDialect): string {
  const { reading } = window;
  const validator = reading.validator;
  const validatorOff = validator
    ? `coalesce(${checkedValue(validator, 'vr', d)}, 0) = 0`
    : undefined;
  const value = checkedValue(reading, 'r', d, validatorOff);

  return `SELECT ${d.text(window.key)} AS k, ts, ${d.float(value)} AS v FROM (
      SELECT timestamp AS ts, ${rawOf(reading, d)} AS r${validator ? `, ${rawOf(validator, d)} AS vr` : ''}
      FROM telemetry
      WHERE ident = ${d.text(window.ident)}
        AND timestamp >= ${d.instant(window.from)}
        AND timestamp <= ${d.instant(window.to)}
      ${d.tail}
    ) AS w${index}`;
}

/** Windows per query: one union branch each, and the parser has limits. */
const WINDOWS_PER_QUERY = 50;

export function chunks<T>(items: T[], size = WINDOWS_PER_QUERY): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
