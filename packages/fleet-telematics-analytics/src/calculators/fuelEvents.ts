import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { Event, FuelState } from '../types/index.js';
import type { FuelProfile } from '../analysis-config/fuelProfile.js';

/**
 * The `createEvent` half of `BaseCalculator`, bound by the calculator.
 * Same shape as the one `trip/segments.ts` takes.
 */
export type CreateEventFn = (
  vehicleId: string,
  type: Event['type'],
  timestamp: Date,
  data: Record<string, unknown>,
  options?: { lat?: number; lon?: number }
) => Event;

/**
 * One detection's answer. `stop` means the message is fully handled — state
 * stamped, nothing more to look for — and the caller returns immediately.
 */
export interface FuelDetection {
  event: Event | null;
  stop: boolean;
}

/** What one message tells the detectors, beyond the profile. */
export interface FuelChange {
  vehicleId: string;
  message: NormalizedMessage;
  /** Smoothed current minus smoothed previous, in litres. */
  change: number;
  smoothedPrevious: number;
  smoothedCurrent: number;
  now: Date;
}

const NONE: FuelDetection = { event: null, stop: false };
const r1 = (value: number) => Math.round(value * 10) / 10;

const handled = (state: FuelState, level: number, at: Date): FuelDetection => {
  state.lastFuelLevel = level;
  state.lastTimestamp = at;
  return { event: null, stop: true };
};

const where = (message: NormalizedMessage) => ({
  lat: message.lat ?? undefined,
  lon: message.lon ?? undefined,
});

const isMoving = (message: NormalizedMessage, p: FuelProfile) =>
  (message.speed ?? 0) > p.movingSpeedKmh;

/**
 * Fill side: a smoothed rise past the minimum, inside a realistic tank and
 * outside the merge window. With a settle time the fill is held and reported
 * by `settleFill` once the level has had that long to stop rising.
 */
export function detectFill(
  state: FuelState,
  c: FuelChange,
  p: FuelProfile,
  createEvent: CreateEventFn
): FuelDetection {
  if (c.change < p.minFillLiters) return NONE;
  if (c.change > p.maxJumpLiters)
    return handled(state, c.message.fuelLevel ?? c.smoothedCurrent, c.now);
  if (p.ignoreFillWhileMoving && isMoving(c.message, p)) return NONE;

  const sinceLastFill = state.lastFillEventTime
    ? c.now.getTime() - state.lastFillEventTime.getTime()
    : Infinity;
  if (sinceLastFill < p.fillMergeMs) return NONE;

  state.lastFillEventTime = c.now;
  if (p.fillSettleMs > 0) {
    state.pendingFill = {
      atMs: c.now.getTime(),
      previousLevel: c.smoothedPrevious,
      ignition: c.message.ignition ?? null,
    };
    return NONE;
  }
  const data = {
    previousLevel: r1(c.smoothedPrevious),
    newLevel: r1(c.smoothedCurrent),
    fillAmount: r1(c.change),
    ignition: c.message.ignition,
  };
  return {
    event: createEvent(c.vehicleId, 'FUEL_FILL', c.now, data, where(c.message)),
    stop: false,
  };
}

/**
 * A held fill, reported once its settle time has passed: from the level
 * before the rise to where the level settled, so a fill that arrived in
 * several steps is one fill of the whole amount.
 */
export function settleFill(
  state: FuelState,
  vehicleId: string,
  message: NormalizedMessage,
  smoothedCurrent: number,
  now: Date,
  p: FuelProfile,
  createEvent: CreateEventFn
): Event | null {
  const pending = state.pendingFill;
  if (!pending || now.getTime() - pending.atMs < p.fillSettleMs) return null;
  state.pendingFill = undefined;

  const amount = smoothedCurrent - pending.previousLevel;
  if (amount < p.minFillLiters) return null;
  const data = {
    previousLevel: r1(pending.previousLevel),
    newLevel: r1(smoothedCurrent),
    fillAmount: r1(amount),
    ignition: pending.ignition,
    settledAfterMs: now.getTime() - pending.atMs,
  };
  return createEvent(vehicleId, 'FUEL_FILL', new Date(pending.atMs), data, where(message));
}

/**
 * Drain side: a smoothed fall past the minimum that is sudden (theft-shaped),
 * physically possible, and happened while standing still in the ignition state
 * the unit watches. Gradual loss is normal consumption and reports nothing; a
 * drop while moving is consumption or noise unless the unit says otherwise.
 */
export function detectDrain(
  state: FuelState,
  c: FuelChange,
  steepestDrop: { litres: number; seconds: number; rateLps: number } | null,
  p: FuelProfile,
  createEvent: CreateEventFn
): FuelDetection {
  if (c.change > -p.minDrainLiters) return NONE;
  const drainAmount = Math.abs(c.change);
  const level = c.message.fuelLevel ?? c.smoothedCurrent;

  // Larger than a tank: a sensor fault, not a theft.
  if (drainAmount > p.maxJumpLiters) return handled(state, level, c.now);

  const sinceLastDrain = state.lastDrainEventTime
    ? c.now.getTime() - state.lastDrainEventTime.getTime()
    : Infinity;
  // Inside the merge window: part of the drain already reported.
  if (sinceLastDrain < p.drainMergeMs) return handled(state, level, c.now);

  const timeSinceLastReading = state.lastTimestamp
    ? c.now.getTime() - state.lastTimestamp.getTime()
    : 0;
  const isSuddenDrop = timeSinceLastReading < p.drainTimeThresholdMs;

  // A drop faster than fuel can physically be removed is the sensor, not a
  // thief. Without this, a float swinging on a 400 L tank reads as 43 L
  // gone in two seconds.
  const impossiblyFast = steepestDrop !== null && steepestDrop.rateLps > p.maxDrainRateLps;
  // Nobody siphons a vehicle that is driving; theft happens where it stands,
  // which includes an idling engine, so this keys on movement, not ignition.
  const moving = !p.detectDrainWhileMoving && isMoving(c.message, p);
  const ignition = c.message.ignition === true;
  const wrongIgnition =
    (p.drainIgnition === 'off' && ignition) || (p.drainIgnition === 'on' && !ignition);

  if (isSuddenDrop && (impossiblyFast || moving || wrongIgnition)) {
    return handled(state, level, c.now);
  }
  // Only sudden drains are reported; gradual is consumption.
  if (!isSuddenDrop) return NONE;

  state.lastDrainEventTime = c.now;
  const data = {
    previousLevel: r1(c.smoothedPrevious),
    newLevel: r1(c.smoothedCurrent),
    drainAmount: r1(drainAmount),
    drainType: 'sudden', // Could be theft
    drainRateLps: steepestDrop ? Math.round(steepestDrop.rateLps * 100) / 100 : null,
    steepestStepLiters: steepestDrop ? r1(steepestDrop.litres) : null,
    speed: c.message.speed ?? null,
    ignition: c.message.ignition,
    timeSinceLastReading,
  };
  return {
    event: createEvent(c.vehicleId, 'FUEL_DRAIN', c.now, data, where(c.message)),
    stop: false,
  };
}
