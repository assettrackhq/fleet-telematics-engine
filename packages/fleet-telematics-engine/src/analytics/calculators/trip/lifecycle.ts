import type { NormalizedMessage } from '../../../ingest/index.js';
import type { Event, TripState } from '../../types/index.js';
import { averageMovingSpeed } from './metrics.js';
import { emitTripStartIfReady } from './segments.js';
import type { TripEndReason, TripStartReason, TripThresholds } from './types.js';

type CreateEventFn = (
  vehicleId: string,
  type: Event['type'],
  timestamp: Date,
  data: Record<string, unknown>,
  options?: { lat?: number; lon?: number }
) => Event;

/** Everything a trip accumulates, back to nothing. */
function clearTrip(state: TripState): void {
  state.inTrip = false;
  state.tripStart = undefined;
  state.tripStartLat = undefined;
  state.tripStartLon = undefined;
  state.startEmitted = false;
  state.startReason = undefined;
  state.startIgnition = undefined;
  state.startSpeed = undefined;
  state.lastPoint = undefined;
  state.pointCount = 0;
  state.speedMax = 0;
  state.speedSum = 0;
  state.speedCount = 0;
  state.totalDistance = 0;
  state.movingMs = 0;
  state.speedMsSum = 0;
  state.speedReported = false;
  state.idleStartTime = undefined;
  state.ignitionOffSince = undefined;
  state.privateOn = undefined;
  state.privateSeen = undefined;
}

/** A trip opens on this message; nothing is emitted until it proves to be one. */
export function beginTrip(
  state: TripState,
  message: NormalizedMessage,
  ignition: boolean | null,
  speed: number | null | undefined,
  startReason: TripStartReason,
  hasValidPosition: boolean
): void {
  clearTrip(state);
  state.inTrip = true;
  state.tripStart = message.timestamp;
  state.tripStartLat = message.lat ?? undefined;
  state.tripStartLon = message.lon ?? undefined;
  state.startReason = startReason;
  state.startIgnition = ignition ?? null;
  state.startSpeed = speed ?? null;
  state.lastPoint = hasValidPosition
    ? { lat: message.lat!, lon: message.lon!, timestamp: message.timestamp }
    : undefined;
  state.pointCount = hasValidPosition ? 1 : 0;
}

/**
 * The private-use sensor's verdict (#115): private when it read on for most of
 * the trip. Nothing when the unit has no such sensor, which keeps the event
 * exactly as it was for every unit that does not.
 */
function privateUse(state: TripState): { privateUse?: boolean } {
  const seen = state.privateSeen ?? 0;
  return seen > 0 ? { privateUse: (state.privateOn ?? 0) * 2 > seen } : {};
}

interface TripEnd {
  endedAt: Date;
  /** When the end became certain; the start's minimums are judged against it. */
  decidedAt: Date;
  reason: TripEndReason;
  /** Where the trip ended when no fix was kept during it. */
  fallback: { lat: number | null; lon: number | null };
}

/** Closes the trip: TRIP_END if it ever qualified as one, then a clean slate. */
export function endTrip(
  state: TripState,
  vehicleId: string,
  end: TripEnd,
  events: Event[],
  thresholds: TripThresholds,
  createEvent: CreateEventFn
): void {
  const tripStartTime = state.tripStart?.getTime() ?? end.endedAt.getTime();
  const tripDurationMs = Math.max(0, end.endedAt.getTime() - tripStartTime);

  if (!state.startEmitted) {
    emitTripStartIfReady(state, vehicleId, end.decidedAt, events, thresholds, createEvent);
  }

  if (state.startEmitted) {
    events.push(
      createEvent(
        vehicleId,
        'TRIP_END',
        end.endedAt,
        {
          endReason: end.reason,
          duration: Math.round(tripDurationMs / 1000),
          distance: Math.round(state.totalDistance * 100) / 100,
          maxSpeed: state.speedMax,
          // The average across the trip, which is the only figure that
          // reconciles with the distance and duration shown beside it; the
          // moving average is reported separately.
          avgSpeed:
            tripDurationMs > 0
              ? Math.round((state.totalDistance / (tripDurationMs / 3600000)) * 10) / 10
              : 0,
          avgMovingSpeed: averageMovingSpeed(state),
          pointCount: state.pointCount,
          endLat: state.lastPoint?.lat ?? end.fallback.lat,
          endLon: state.lastPoint?.lon ?? end.fallback.lon,
          startTimestamp: state.tripStart?.toISOString(),
          ...privateUse(state),
        },
        { lat: state.tripStartLat, lon: state.tripStartLon }
      )
    );
  }

  clearTrip(state);
}
