/**
 * One point of a `raw` fuel sensor's calibration curve.
 *
 * It lives here because the shape was being invented twice: the vehicle form
 * wrote `{ x, y }` while the normalizer read `{ raw, liters }`, so a table
 * entered in the UI produced no usable reading at all — and, because nothing
 * validated it, a `NaN` fuel level rather than a missing one.
 */
export interface CalibrationPoint {
  /** What the sensor reports (ADC counts, or whatever the device sends). */
  raw: number;
  /** How many litres that reading means. */
  liters: number;
}

/**
 * Whether a calibration table can actually be interpolated.
 *
 * Length alone is not enough: two points at the same raw value describe a
 * vertical line, and a table of the wrong shape parses as an array of objects
 * with no `raw` at all.
 *
 * Hand-rolled rather than a schema parse because the normalizer calls this
 * once per telemetry message; use a schema at request boundaries, where the
 * cost is paid once.
 */
export function isUsableCalibration(value: unknown): value is CalibrationPoint[] {
  if (!Array.isArray(value) || value.length < 2) return false;

  const rawValues = new Set<number>();
  for (const point of value) {
    if (!point || typeof point !== 'object') return false;
    const { raw, liters } = point as { raw?: unknown; liters?: unknown };
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return false;
    if (typeof liters !== 'number' || !Number.isFinite(liters) || liters < 0) return false;
    rawValues.add(raw);
  }

  // Two points at the same raw value give interpolation nothing to span.
  return rawValues.size >= 2;
}
