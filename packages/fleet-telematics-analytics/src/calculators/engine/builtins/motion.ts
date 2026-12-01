import type { Calculator } from '../schema.js';

export const idle: Calculator = {
  slug: 'idle',
  name: 'Idling',
  severity: 'MEDIUM',
  isEnabled: true,
  partitionBy: null,
  // Engine running, vehicle not moving. The pair is what makes it idling
  // rather than parking. Five km/h is `IdleCalculator.SPEED_THRESHOLD`, not a
  // rounder number picked here: at three, a lorry creeping in traffic reads
  // as moving and its idling goes unrecorded.
  selectors: [{ type: 'expression', expr: '$ignition && $speed < 5' }],
  // maxInactiveS is zero rather than a smoothing window: the old calculator
  // ends idling on the first moving message, and a window here would merge
  // two stops either side of a short pull-forward into one.
  behavior: {
    minActiveS: 300,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 300,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [
    { type: 'duration', as: 'duration' },
    { type: 'parameter', sensor: 'fuelLevel', method: 'first', as: 'fuelStart' },
    { type: 'parameter', sensor: 'fuelLevel', method: 'last', as: 'fuelEnd' },
  ],
  notifications: { onStart: null, onEnd: {} },
  // Idling burns fuel but breaks nothing — it stays in Efficiency, out of
  // the driving score, unless a fleet opts in by adding a block.
  scoring: null,
};

/**
 * Standing still, briefly. Longer than five minutes is a parking, which is
 * the calculator below.
 *
 * `stop` and `parking` are not dynamic event rules: a rule fires the moment
 * its minimum elapses rather than when the vehicle moves again — so every stop
 * would be exactly sixty seconds long whatever actually happened, and a
 * four-minute wait at a gate would read as one minute. An interval has both
 * ends by construction, which is the point of having them here.
 */
export const stop: Calculator = {
  slug: 'stop',
  name: 'Stop',
  severity: 'LOW',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '$speed == 0' }],
  behavior: {
    // The dynamic rule's `minDuration`.
    minActiveS: 60,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 60,
    // Its `maxDuration`, and it has to discard rather than clamp — see the
    // schema. Past five minutes this is a parking and that calculator has it.
    maxDurationS: 300,
    minDistanceKm: null,
  },
  counters: [{ type: 'duration', as: 'duration' }],
  notifications: { onStart: null, onEnd: null },
  scoring: null,
};

/**
 * Engine off, for long enough that it is not a stop.
 *
 * Ignition rather than speed, which is what separates it from `stop`: a
 * vehicle idling at a kerb has not parked, however long it sits there.
 */
export const parking: Calculator = {
  slug: 'parking',
  name: 'Parking',
  severity: 'LOW',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '!$ignition' }],
  behavior: {
    minActiveS: 300,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 300,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [{ type: 'duration', as: 'duration' }],
  notifications: { onStart: null, onEnd: null },
  scoring: null,
};
