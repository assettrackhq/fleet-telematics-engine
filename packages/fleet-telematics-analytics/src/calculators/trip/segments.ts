import type { Event, TripState } from '../../types/index.js';
import type { TripStartReason, TripThresholds } from './types.js';

export { rehydrateTripState } from './rehydrate.js';

type CreateEventFn = (
  vehicleId: string,
  type: Event['type'],
  timestamp: Date,
  data: Record<string, unknown>,
  options?: { lat?: number; lon?: number }
) => Event;

export function resolveMovement(
  speed: number | null | undefined,
  movement: boolean | null,
  speedThreshold: number
): boolean | null {
  if (typeof speed === 'number') {
    return speed >= speedThreshold;
  }
  if (typeof movement === 'boolean') {
    return movement;
  }
  return null;
}

export function shouldStartTrip(
  state: TripState,
  currentIgnition: boolean | null,
  movement: boolean | null
): boolean {
  if (currentIgnition === true && state.lastIgnition === false) {
    return true;
  }

  if (movement === true && state.lastMovement !== true && currentIgnition !== false) {
    return true;
  }

  return false;
}

export function getStartReason(
  state: TripState,
  currentIgnition: boolean | null,
  movement: boolean | null
): TripStartReason {
  if (currentIgnition === true && state.lastIgnition === false) {
    return 'ignition_on';
  }
  if (movement === true && state.lastMovement !== true) {
    return 'movement_detected';
  }
  return 'unknown';
}

export function emitTripStartIfReady(
  state: TripState,
  vehicleId: string,
  currentTimestamp: Date,
  events: Event[],
  thresholds: TripThresholds,
  createEvent: CreateEventFn
): void {
  if (state.startEmitted || !state.tripStart) {
    return;
  }

  const tripDurationMs = currentTimestamp.getTime() - state.tripStart.getTime();
  const hasMinDuration = tripDurationMs >= thresholds.minTripDurationMs;
  const hasMinDistance = state.totalDistance >= thresholds.minTripDistanceKm;

  // Sustained movement, not a single sample above the threshold. The old gate
  // was `speedMax >= minMovingSpeed`, so one GPS blip while parked was enough
  // to open a trip that then closed on the idle timeout — which is how 0.0 km
  // "trips" reached the list. Distance alone cannot gate it either: a device
  // that reports no position never accumulates any.
  const hasSustainedMovement = (state.movingMs ?? 0) >= thresholds.minMovingMs;

  /**
   * Which of the two decides, rather than either of them.
   *
   * As an `or` this let a vehicle shuffling round a yard open a trip: a minute
   * above 3 km/h is sustained movement whether or not it goes anywhere. Measured
   * on a truck fleet, that was 414 of 670 trips in a week under a kilometre —
   * 159 of them under 200 m, averaging 9 km/h, five minutes long, and 85% of
   * them ending at the address they started from. Manoeuvring, filed as
   * journeys, and it filled half the trips screen.
   *
   * Sustained movement was only ever the answer for a device with no distance
   * to judge by — a tracker reporting speed from the vehicle while its GPS sits
   * on one coordinate — so that is the only case it answers now. The moment
   * there is any distance at all, distance decides, which is what
   * `minTripDistanceKm` has meant all along. A yard shuffle accumulates a
   * little and is held to the minimum; a stuck fix accumulates exactly none and
   * still opens its trip.
   */
  const hasWentSomewhere = state.totalDistance > 0 ? hasMinDistance : hasSustainedMovement;

  /**
   * Distance with no motion behind it. A parked vehicle with its ignition on
   * keeps reporting, and its fix wanders: that drift has been measured adding
   * up to half a kilometre at a reported speed of zero throughout, and opening
   * "trips" that start and end at the same second. When the tracker
   * does report speed and every reading was zero, the distance is the GPS, not
   * the vehicle. A tracker that sends no speed at all is still judged by
   * distance, as above.
   */
  const isDrift =
    state.speedReported === true && state.speedMax === 0 && (state.movingMs ?? 0) === 0;

  if (!hasMinDuration || !hasWentSomewhere || isDrift) {
    return;
  }

  events.push(
    createEvent(
      vehicleId,
      'TRIP_START',
      state.tripStart,
      {
        startReason: state.startReason ?? 'unknown',
        ignition: state.startIgnition ?? null,
        speed: state.startSpeed ?? 0,
      },
      {
        lat: state.tripStartLat,
        lon: state.tripStartLon,
      }
    )
  );

  state.startEmitted = true;
}
