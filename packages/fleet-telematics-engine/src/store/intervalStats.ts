import type { SeriesColumn } from './index.js';
import { toNumber } from './series.js';

/**
 * What both backends share for sensor statistics over intervals (#265): the
 * request shape, and the reading of their result rows.
 *
 * A reading is described rather than handed over as SQL, so each backend
 * compiles it into its own dialect and neither trusts the other's text. It
 * says what a sensor resolver does to one message — source chain,
 * scale and offset, calculation table, bounds, range, bit, inversion,
 * validator — so a statistic agrees with the live value of the same sensor.
 */
export interface StatReading {
  /** A typed column, or open-map keys tried in order, first present wins. */
  source: { column: SeriesColumn } | { sensors: string[] };
  /** A measurement aggregates its value; a digital sensor reads 1 when on, 0 when off. */
  kind: 'measurement' | 'digital';
  scale: number;
  offset: number;
  /** Piecewise-linear, clamped at both ends, as `calibrate` reads it. */
  calibration?: { raw: number; value: number }[];
  /** The raw reading must lie inside these, or the message reads nothing. */
  lower?: number;
  upper?: number;
  /** The value must lie inside these, or the message reads nothing. */
  min?: number;
  max?: number;
  bit?: number;
  invert?: boolean;
  /** Another sensor that must read on for this one to count. */
  validator?: Omit<StatReading, 'validator'>;
}

/** One sensor over one record's window: `[from, to]`, both ends included. */
export interface StatWindow {
  /** Echoed back as the key of the result. */
  key: string;
  ident: string;
  from: Date;
  to: Date;
  reading: StatReading;
}

/**
 * The figures for one window. Everything is null when the window holds no
 * reading; one reading gives initial = final = min = max = avg, a delta of 0
 * and no time on — there is no step to measure either across.
 */
export interface IntervalStats {
  count: number;
  initial: number | null;
  final: number | null;
  min: number | null;
  max: number | null;
  avg: number | null;
  /** Sum of the steps forward; a step backwards is a counter reset and counts 0. */
  delta: number | null;
  /** Seconds a digital sensor held on, from one message to the next. */
  onSeconds: number | null;
}

/**
 * The longest silence between two messages that still counts as time a digital
 * sensor held on: past it the tracker was out of reach, and the state across
 * the gap is a guess. Shared by the live accumulators and the SQL below.
 */
export const MAX_GAP_SECONDS = 15 * 60;

/**
 * Rows aliased `k`, `n`, `initial`, `final`, `min_v`, `max_v`, `avg_v`,
 * `delta`, `on_s`, one per window that held a reading, by key. A window with
 * none has no row and no entry: absent, not zero.
 */
export function toIntervalStats(rows: Record<string, unknown>[]): Map<string, IntervalStats> {
  const out = new Map<string, IntervalStats>();
  for (const row of rows) {
    const count = toNumber(row.n) ?? 0;
    if (count === 0) continue;
    out.set(String(row.k), {
      count,
      initial: toNumber(row.initial),
      final: toNumber(row.final),
      min: toNumber(row.min_v),
      max: toNumber(row.max_v),
      avg: toNumber(row.avg_v),
      delta: toNumber(row.delta) ?? 0,
      onSeconds: toNumber(row.on_s) ?? 0,
    });
  }
  return out;
}

/** Sorted, and only the points that can be interpolated between. */
export function calibrationPoints(reading: StatReading): { raw: number; value: number }[] {
  return [...(reading.calibration ?? [])]
    .filter((p) => Number.isFinite(p.raw) && Number.isFinite(p.value))
    .sort((a, b) => a.raw - b.raw);
}
