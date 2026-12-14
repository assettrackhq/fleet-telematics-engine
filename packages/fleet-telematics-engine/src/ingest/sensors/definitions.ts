import { z } from 'zod';
import { expressionSchema } from '../expressions/index.js';

/**
 * What a device's parameter is called, and what it means.
 *
 * A tracker sends `io_239`, `din1`, `can.fuel.level`. A calculator wants to say
 * `$ignition`, `$doorFront`, `$fuelLevel`. The gap between those two is this
 * document: a per-device-type mapping that names a protocol parameter and says
 * how to read it.
 *
 * It sits beside `SensorConfig`, which has always done exactly this for seven
 * fixed channels — speed, mileage, fuel, both voltages, ignition, driver key.
 * That is not replaced: those seven are normalised before a message is stored
 * and every existing reader depends on them. What this adds is the open half —
 * any parameter, any name — read at the moment an expression asks for it rather
 * than baked into the stored message.
 *
 * Read-time on purpose. A mapping corrected today then applies to the telemetry
 * already in ClickHouse, and getting one wrong costs a re-read rather than a
 * re-ingest.
 */

/** A raw-message path, e.g. `io_239` or `can.fuel.level`. */
const SOURCE = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;

/**
 * Where to look, in order, first hit wins.
 *
 * A chain rather than one path because firmware moves: a device that stops
 * sending `engine.ignition.status` and starts sending `din` reports ignition
 * off from that moment — no idle time anywhere. `IgnitionConfig.fallback`
 * exists for that case; this is the same idea without a limit of two.
 */
const sources = z.array(z.string().regex(SOURCE)).min(1).max(8);

// Not the shared CalibrationPointSchema: that one is fuel-specific (`liters`), this curve maps to any unit.
const calibrationPoint = z.object({ raw: z.number(), value: z.number() });

/** A sensor name, as an expression is allowed to spell one after `$`. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/**
 * What a unit's sensor (#110) adds on top of reading the parameter, all
 * optional so a mapping without them reads exactly as before: the raw reading
 * must lie within `lower`..`upper`, the value within `min`..`max`, and the
 * `validator` sensor must read on — otherwise the sensor reads null.
 */
const checks = {
  lower: z.number().optional(),
  upper: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  validator: z.string().regex(NAME).optional(),
};

const sensorDefinitionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('measurement'),
    sources,
    /** Free text: `L`, `°C`, `bar`. Carried for display, never for arithmetic. */
    unit: z.string().max(16).optional(),
    /** Applied before calibration, so a curve is written in real units. */
    scale: z.number().default(1),
    offset: z.number().default(0),
    /**
     * Piecewise-linear curve, the same shape the fuel calibration already uses.
     * Points are sorted on load; between two of them the reading interpolates,
     * outside the ends it clamps unless `extend` is set — a tank sensor
     * reading below its lowest calibrated point is at the bottom, not negative.
     */
    calibration: z.array(calibrationPoint).max(64).optional(),
    /** Continue the end segments instead of clamping; see `calibrate`. */
    extend: z.boolean().default(false),
    ...checks,
  }),
  z.object({
    type: z.literal('digital'),
    sources,
    /**
     * Which bit to read when the source is a bitmask rather than a flag.
     * Without it a `din` of 32980 is "greater than zero" and a door reads
     * permanently open.
     */
    bit: z.number().int().min(0).max(63).optional(),
    invert: z.boolean().default(false),
    ...checks,
  }),
  z.object({
    type: z.literal('state'),
    sources,
    /**
     * Code to name: `{ "0": "off", "1": "idle", "2": "working" }`. An unmapped
     * code reads as null rather than as its number, because a calculator
     * comparing `$pto == 'working'` should not silently match nothing while
     * looking like it could.
     */
    states: z.record(z.string(), z.string().min(1).max(64)),
    ...checks,
  }),
  z.object({
    /** An identifier read as text: a driver key past the first slot. */
    type: z.literal('text'),
    sources,
    ...checks,
  }),
  z.object({
    type: z.literal('virtual'),
    /** An expression over other sensors — including other virtual ones. */
    expr: expressionSchema('selector'),
    ...checks,
  }),
]);

export const sensorDefinitionsSchema = z.record(z.string().regex(NAME), sensorDefinitionSchema);

export type SensorDefinitions = z.infer<typeof sensorDefinitionsSchema>;

/**
 * The value at a raw path, or undefined when the message does not carry it.
 *
 * Undefined and null are different here and the difference decides a fallback:
 * a path the message omits moves to the next source, a path the device sent as
 * null is an answer — the sensor is present and reads nothing.
 */
function atPath(raw: Record<string, unknown>, path: string): unknown {
  if (Object.hasOwn(raw, path)) return raw[path];

  let current: unknown = raw;
  for (const segment of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    if (!Object.hasOwn(current as Record<string, unknown>, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** The first source the message actually carries. */
export function firstPresent(raw: Record<string, unknown>, paths: string[]): unknown {
  for (const path of paths) {
    const value = atPath(raw, path);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Interpolates a reading through a calibration curve.
 *
 * Clamped at both ends rather than extrapolated: a curve describes the range
 * somebody measured, and a straight line beyond it is a guess presented as a
 * measurement. `extend` opts in to the guess: the slope of the first two points
 * continues below the start and that of the last two above the end, for a
 * table measured only part of the way (a tank filled to 90%).
 */
export function calibrate(
  value: number,
  points: { raw: number; value: number }[],
  options: { extend?: boolean } = {}
): number {
  if (points.length === 0) return value;

  const sorted = [...points].sort((a, b) => a.raw - b.raw);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (value <= first.raw || value >= last.raw) {
    const below = value <= first.raw;
    const end = below ? first : last;
    const next = below ? sorted[1] : sorted[sorted.length - 2];
    const span = next ? Math.abs(next.raw - end.raw) : 0;
    // A single point or a zero-span end segment has no slope: the end value.
    if (!options.extend || value === end.raw || span === 0) return end.value;
    return end.value + ((value - end.raw) / (next.raw - end.raw)) * (next.value - end.value);
  }

  for (let i = 1; i < sorted.length; i += 1) {
    const low = sorted[i - 1];
    const high = sorted[i];
    if (value <= high.raw) {
      const span = high.raw - low.raw;
      // Two points at the same raw reading: no slope to interpolate along, so
      // take the lower one rather than dividing by zero.
      if (span === 0) return low.value;
      return low.value + ((value - low.raw) / span) * (high.value - low.value);
    }
  }

  return sorted[sorted.length - 1].value;
}
