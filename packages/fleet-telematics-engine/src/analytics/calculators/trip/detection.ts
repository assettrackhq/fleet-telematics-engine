import type { NormalizedMessage } from '../../../ingest/index.js';
import { DEFAULT_TRIP_PROFILE } from '../../analysis-config/tripProfile.js';
import type { TripState } from '../../types/index.js';
import type { TripThresholds } from './types.js';

type DistanceFn = (lat1: number, lon1: number, lat2: number, lon2: number) => number;

/** One message as trip detection reads it, after the unit's settings (#115) have had their say. */
export interface TripInputs {
  /** Null when ignition is not one of the unit's detection sources. */
  ignition: boolean | null;
  speed: number | null | undefined;
  movement: boolean | null;
  hasValidPosition: boolean;
}

/** km/h between the last kept fix and this message's, or null when there is no interval to judge. */
function impliedSpeed(
  state: TripState,
  message: NormalizedMessage,
  distance: DistanceFn
): number | null {
  const fix = state.lastFix;
  if (!fix) return null;
  const hours = (message.timestamp.getTime() - fix.atMs) / 3_600_000;
  if (hours <= 0) return null;
  return distance(fix.lat, fix.lon, message.lat!, message.lon!) / hours;
}

/**
 * Applies the unit's detection settings to one message.
 *
 * On the defaults — ignition and speed, no jump filter — every branch below
 * reduces to what `resolveMovement` has always answered: speed against the
 * threshold, the tracker's movement flag when there is no speed, else nothing.
 * The GPS fix is only remembered when a setting reads it, so a unit on the
 * defaults carries the same state it always did.
 */
export function readTripInputs(
  message: NormalizedMessage,
  state: TripState,
  thresholds: TripThresholds,
  validPosition: boolean,
  distance: DistanceFn
): TripInputs {
  const detection = thresholds.detection ?? DEFAULT_TRIP_PROFILE.detection;
  const maxValid = thresholds.maxValidSpeedKmh ?? 0;
  const bySpeed = detection.includes('speed');
  const byGps = detection.includes('gps');

  let speed = message.speed;
  let hasValidPosition = validPosition;
  const implied = hasValidPosition ? impliedSpeed(state, message, distance) : null;

  if (maxValid > 0) {
    // A reading or a fix no vehicle could produce is a glitch, not a journey.
    if (typeof speed === 'number' && speed > maxValid) speed = null;
    if (implied !== null && implied > maxValid) hasValidPosition = false;
  }

  const ignition = detection.includes('ignition') ? message.ignition : null;

  let movement: boolean | null = null;
  if (bySpeed && typeof speed === 'number') {
    movement = speed >= thresholds.speedThreshold;
  } else if (byGps && hasValidPosition && implied !== null) {
    movement = implied >= thresholds.speedThreshold;
  } else if (bySpeed && typeof message.movement === 'boolean') {
    movement = message.movement;
  } else if (!bySpeed && !byGps) {
    // Ignition alone: the unit is under way while its engine runs.
    movement = typeof ignition === 'boolean' ? ignition : null;
  }

  if (hasValidPosition && (byGps || maxValid > 0)) {
    state.lastFix = { lat: message.lat!, lon: message.lon!, atMs: message.timestamp.getTime() };
  }

  return { ignition, speed, movement, hasValidPosition };
}
