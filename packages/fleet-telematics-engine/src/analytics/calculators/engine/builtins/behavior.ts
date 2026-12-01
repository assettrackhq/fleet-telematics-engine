import type { Calculator } from '../schema.js';
import { BUILTIN_SCORING } from './scoring.js';

export const speeding: Calculator = {
  slug: 'speeding',
  name: 'Speeding',
  severity: 'HIGH',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '$speed > 90' }],
  // Ten seconds before it counts: a GPS spike is one sample, and a rule that
  // fires on one sample reports a fleet of speeders.
  //
  // `maxInactiveS` stands in for `SpeedCalculator.HYSTERESIS_BUFFER`. A
  // selector is a question about one message, so it cannot ask "still
  // speeding until you drop two below" — but the reason the buffer exists is
  // to stop a vehicle holding the limit from logging a dozen offences, and a
  // five-second window answers that without a second threshold to tune.
  behavior: {
    minActiveS: 10,
    maxActiveS: null,
    maxInactiveS: 5,
    minDurationS: 10,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [
    { type: 'duration', as: 'duration' },
    { type: 'distance', as: 'distance' },
    { type: 'parameter', sensor: 'speed', method: 'max', as: 'maxSpeed' },
    { type: 'parameter', sensor: 'speed', method: 'avg', as: 'avgSpeed' },
    // Kilometres over the limit, not absolute speed: the tiers below are
    // excess tiers, and the 90 here must stay the same number as the one in
    // the selector above — an operator retuning the limit changes both
    // through the profile ladder.
    { type: 'excess', sensor: 'speed', threshold: 90, as: 'maxExcess' },
    { type: 'parameter', sensor: 'lat', method: 'first', as: 'startLat' },
    { type: 'parameter', sensor: 'lon', method: 'first', as: 'startLon' },
    { type: 'parameter', sensor: 'lat', method: 'last', as: 'endLat' },
    { type: 'parameter', sensor: 'lon', method: 'last', as: 'endLon' },
  ],
  notifications: { onStart: { delayS: 30 }, onEnd: {} },
  scoring: BUILTIN_SCORING.speeding,
};

/**
 * Harsh manoeuvres, from the tracker's own accelerometer.
 *
 * `$harshEvent` is 1/2/3 for acceleration/braking/cornering, `peakG` the
 * magnitude in g — both read through the open sensor definitions, so a
 * fleet maps its own parameter names without touching this document. A
 * vehicle with no such sensor never matches the selector, which is what
 * keeps this from double-counting with the GPS fallback: that path writes
 * the same slugs for vehicles the sensor never reaches.
 *
 * All-zero behaviour: a harsh event is one message. It opens on that
 * message and closes on the next inactive one, so begin and end coincide.
 */
export const harshAcceleration: Calculator = {
  slug: 'harsh-acceleration',
  name: 'Harsh acceleration',
  severity: 'MEDIUM',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '$harshEvent == 1' }],
  behavior: {
    minActiveS: 0,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 0,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [
    { type: 'duration', as: 'duration' },
    { type: 'distance', as: 'distance' },
    { type: 'parameter', sensor: 'speed', method: 'max', as: 'maxSpeed' },
    { type: 'parameter', sensor: 'harshValue', method: 'max', as: 'peakG' },
    { type: 'parameter', sensor: 'lat', method: 'first', as: 'startLat' },
    { type: 'parameter', sensor: 'lon', method: 'first', as: 'startLon' },
    { type: 'parameter', sensor: 'lat', method: 'last', as: 'endLat' },
    { type: 'parameter', sensor: 'lon', method: 'last', as: 'endLon' },
  ],
  notifications: { onStart: null, onEnd: {} },
  scoring: BUILTIN_SCORING.harshAcceleration,
};

export const harshBraking: Calculator = {
  slug: 'harsh-braking',
  name: 'Harsh braking',
  severity: 'MEDIUM',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '$harshEvent == 2' }],
  behavior: {
    minActiveS: 0,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 0,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [
    { type: 'duration', as: 'duration' },
    { type: 'distance', as: 'distance' },
    { type: 'parameter', sensor: 'speed', method: 'max', as: 'maxSpeed' },
    { type: 'parameter', sensor: 'harshValue', method: 'max', as: 'peakG' },
    { type: 'parameter', sensor: 'lat', method: 'first', as: 'startLat' },
    { type: 'parameter', sensor: 'lon', method: 'first', as: 'startLon' },
    { type: 'parameter', sensor: 'lat', method: 'last', as: 'endLat' },
    { type: 'parameter', sensor: 'lon', method: 'last', as: 'endLon' },
  ],
  notifications: { onStart: null, onEnd: {} },
  scoring: BUILTIN_SCORING.harshBraking,
};

export const harshCornering: Calculator = {
  slug: 'harsh-cornering',
  name: 'Harsh cornering',
  severity: 'MEDIUM',
  isEnabled: true,
  partitionBy: null,
  selectors: [{ type: 'expression', expr: '$harshEvent == 3' }],
  behavior: {
    minActiveS: 0,
    maxActiveS: null,
    maxInactiveS: 0,
    minDurationS: 0,
    maxDurationS: null,
    minDistanceKm: null,
  },
  counters: [
    { type: 'duration', as: 'duration' },
    { type: 'distance', as: 'distance' },
    { type: 'parameter', sensor: 'speed', method: 'max', as: 'maxSpeed' },
    { type: 'parameter', sensor: 'harshValue', method: 'max', as: 'peakG' },
    { type: 'parameter', sensor: 'lat', method: 'first', as: 'startLat' },
    { type: 'parameter', sensor: 'lon', method: 'first', as: 'startLon' },
    { type: 'parameter', sensor: 'lat', method: 'last', as: 'endLat' },
    { type: 'parameter', sensor: 'lon', method: 'last', as: 'endLon' },
  ],
  notifications: { onStart: null, onEnd: {} },
  scoring: BUILTIN_SCORING.harshCornering,
};
