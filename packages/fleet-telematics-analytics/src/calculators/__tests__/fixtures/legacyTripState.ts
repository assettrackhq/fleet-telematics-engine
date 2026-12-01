/** The trip-opening and trip-closing state resets of LegacyTripCalculator.process, kept verbatim. */
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { TripState } from '../../../types/index.js';
import { getStartReason, type resolveMovement } from '../../trip/segments.js';

export function openTrip(
  tripState: TripState,
  message: NormalizedMessage,
  movement: ReturnType<typeof resolveMovement>,
  hasValidPosition: boolean
) {
  const currentIgnition = message.ignition;
  const currentSpeed = message.speed;
  const currentTimestamp = message.timestamp;
  tripState.inTrip = true;
  tripState.tripStart = currentTimestamp;
  tripState.tripStartLat = message.lat ?? undefined;
  tripState.tripStartLon = message.lon ?? undefined;
  tripState.startEmitted = false;
  tripState.startReason = getStartReason(tripState, currentIgnition, movement);
  tripState.startIgnition = currentIgnition ?? null;
  tripState.startSpeed = currentSpeed ?? null;
  tripState.lastPoint = hasValidPosition
    ? { lat: message.lat!, lon: message.lon!, timestamp: currentTimestamp }
    : undefined;
  tripState.pointCount = hasValidPosition ? 1 : 0;
  tripState.speedMax = 0;
  tripState.speedSum = 0;
  tripState.speedCount = 0;
  tripState.totalDistance = 0;
  tripState.movingMs = 0;
  tripState.speedMsSum = 0;
  tripState.speedReported = false;
  tripState.idleStartTime = undefined;
  tripState.ignitionOffSince = undefined;
}

export function closeTrip(tripState: TripState) {
  tripState.inTrip = false;
  tripState.tripStart = undefined;
  tripState.tripStartLat = undefined;
  tripState.tripStartLon = undefined;
  tripState.startEmitted = false;
  tripState.startReason = undefined;
  tripState.startIgnition = undefined;
  tripState.startSpeed = undefined;
  tripState.lastPoint = undefined;
  tripState.pointCount = 0;
  tripState.speedMax = 0;
  tripState.speedSum = 0;
  tripState.speedCount = 0;
  tripState.totalDistance = 0;
  tripState.movingMs = 0;
  tripState.speedMsSum = 0;
  tripState.speedReported = false;
  tripState.idleStartTime = undefined;
  tripState.ignitionOffSince = undefined;
}
