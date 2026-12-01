/**
 * Fuel burnt over a period: what was in the tank at the start, minus what is
 * there at the end, plus whatever was put in.
 *
 * Summing every downward step of the level instead counts the float's every dip
 * as fuel burnt and throws the matching rise away; on one fleet that read 1.55x
 * what the vehicles used. Both telemetry backends and every screen use this one
 * rule, so a figure means the same wherever it is shown.
 *
 * `refilled` is the volume of the refuel events inside the period. It is an
 * input, not something this function can find: a rollup built at insert time
 * sees one batch of points, never two points either side of a refuel.
 *
 * Floored at zero. A period whose refills outweigh its burn would otherwise be
 * negative, and a negative day is subtracted from the days around it.
 */
export function fuelConsumed(input: {
  /** The level the period opens at. */
  opening: number;
  /** The level the period closes at. */
  closing: number;
  /** Litres added by refuel events in the period. */
  refilled: number;
}): number {
  return Math.max(0, input.opening - input.closing + input.refilled);
}

/** A bucket's fuel readings, as the telemetry store returns them. */
export interface FuelReadings {
  first_fuel: number;
  last_fuel: number;
}

/**
 * Where each bucket of one vehicle opens: at the level the bucket before it
 * closed, so what left the tank between the last point of one day and the first
 * of the next belongs to a day. The first bucket opens at its own first reading.
 * `rows` must be oldest first.
 */
export function openingLevels(rows: FuelReadings[]): number[] {
  return rows.map((row, index) => (index === 0 ? row.first_fuel : rows[index - 1].last_fuel));
}
