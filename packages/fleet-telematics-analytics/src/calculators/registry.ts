import type { BaseCalculator } from './BaseCalculator.js';
import { driverCalculator } from './driver/index.js';
import { ecoDrivingCalculator } from './EcoDrivingCalculator.js';
import { fuelCalculator } from './FuelCalculator.js';
import { geofenceCalculator } from './GeofenceCalculator.js';
import { harshEventCalculator } from './HarshEventCalculator.js';
import { idleCalculator } from './IdleCalculator.js';
import { speedCalculator } from './SpeedCalculator.js';
import { tripCalculator } from './TripCalculator.js';

/** Which calculators exist, in which order they run, and what they start from. */

/**
 * Pseudo-calculator holding the newest timestamp already processed per device.
 *
 * Every calculator here is an online state machine reading `lastTimestamp`,
 * `lastSpeed`, `lastFuelLevel` and so on, and every one of them advanced that
 * state unconditionally — including for a message older than the one before it.
 * A late arrival therefore rewound the machine into the past, and the next
 * legitimate message was compared against it: a speed delta measured over the
 * wrong interval, an idle period reopened, a fuel drop invented out of a level
 * that had already been superseded.
 *
 * The ingestion path sorts each batch by timestamp, so this only bites across
 * batches — which is exactly what a provider does when it flushes a buffer
 * after an outage.
 *
 * Guarding in one place rather than in each calculator is deliberate: five
 * copies of this rule would be five chances for the sixth calculator to be
 * written without it. Skipping loses no data — telemetry is written to storage
 * on a separate path, before this runs.
 */
export const WATERMARK_STATE = '__watermark';

/**
 * All available calculators
 */
export const calculators: BaseCalculator[] = [
  // Driver identification runs before trip so the active driver is up to date
  // when a trip starts/ends for the same batch.
  driverCalculator,
  tripCalculator,
  speedCalculator,
  idleCalculator,
  fuelCalculator,
  geofenceCalculator,
  harshEventCalculator,
  // EcoDrivingCalculator MUST run LAST: it consumes the events emitted above for
  // the same message (TRIP_START/TRIP_END from trip, HARSH_* from harsh) via the
  // `priorEvents` argument, so every contributing calculator must have run first.
  ecoDrivingCalculator,
];

/**
 * Get initial states for all calculators
 */
export function getAllInitialStates(): Record<string, Record<string, unknown>> {
  const states: Record<string, Record<string, unknown>> = {};

  for (const calculator of calculators) {
    states[calculator.name] = calculator.getInitialState();
  }

  return states;
}

/**
 * State keys to prefetch before a batch.
 *
 * Includes the watermark, which is not a calculator but is read and written
 * exactly like one. Leaving it out would fetch nothing for it, so the guard
 * would see `undefined` on every batch and only ever protect within a batch —
 * which the sort already does. The bug it exists for lives between batches.
 */
export function getCalculatorNames(): string[] {
  return [...calculators.map((c) => c.name), WATERMARK_STATE];
}
