import type { TripState } from '../../types/index.js';
import type { TripEndCheck } from './types.js';

/**
 * Decides when a trip is over.
 *
 * The rule is that a trip ends when the vehicle has stopped moving — not when a
 * wire says the ignition went off. Trackers report that flag unreliably: a
 * vehicle has been recorded doing 11 km/h with `ignition = 0` and 28 V
 * on the bus, which is an alternator charging, not a parked truck. Ending on
 * the first such sample cut one continuous 3h44m journey into five "trips"
 * separated by gaps of four to thirteen seconds. It accounted for 63% of all
 * trip endings.
 *
 * So movement decides, and ignition-off only shortens the wait: a vehicle that
 * has stopped *and* reports its ignition off is very likely parked, so it need
 * not wait out the full idle timeout — but it does have to stay that way long
 * enough to rule out a flicker.
 *
 * What this does not yet handle is a vehicle that never quite settles. A single
 * sample with movement true clears the stop clock outright, so one twitch every
 * few minutes keeps a trip open indefinitely. Of 392 trips recorded in one day,
 * eighteen ran over an hour while covering under two kilometres and the longest
 * lasted thirteen hours and fifty-one minutes — a working day recorded as one
 * journey.
 *
 * The obvious guard is to require the vehicle to have actually left the spot
 * before the clock is cleared, rather than merely to have reported motion. That
 * threshold cannot be chosen from evidence today: `movement` is the flag this
 * function turns on and it is not stored in ClickHouse, so no historical replay
 * can reproduce a single trip boundary. Substituting `speed > 0` is not a
 * stand-in — across the same sample, stretches where speed read a flat zero
 * covered up to 33 km. Persisting the movement flag is the prerequisite for
 * fixing this properly.
 */
export function checkTripEnd(
  state: TripState,
  currentIgnition: boolean | null,
  movement: boolean | null,
  currentTimestamp: Date,
  idleTimeoutMs: number,
  ignitionOffGraceMs: number
): TripEndCheck {
  // A moving vehicle is on a trip, whatever the ignition flag claims.
  if (movement === true) return { shouldEnd: false, reason: '' };

  const stoppedSince = state.idleStartTime;
  if (!stoppedSince) return { shouldEnd: false, reason: '' };

  if (currentIgnition === false && state.ignitionOffSince) {
    const offMs = currentTimestamp.getTime() - state.ignitionOffSince.getTime();
    if (offMs >= ignitionOffGraceMs) {
      // The trip ended when the vehicle stopped, not when we became sure of it.
      return { shouldEnd: true, reason: 'ignition_off', endedAt: stoppedSince };
    }
  }

  const stoppedMs = currentTimestamp.getTime() - stoppedSince.getTime();
  if (stoppedMs >= idleTimeoutMs) {
    return { shouldEnd: true, reason: 'idle_timeout', endedAt: stoppedSince };
  }

  return { shouldEnd: false, reason: '' };
}

/**
 * Tracks how long the vehicle has been stationary, and how long its ignition
 * has been reported off. Both are cleared the moment the vehicle moves again,
 * which is what keeps a traffic light or a delivery stop from ending the trip.
 */
export function updateIdleState(
  state: TripState,
  movement: boolean | null,
  currentIgnition: boolean | null,
  currentTimestamp: Date
): void {
  if (movement === true) {
    state.idleStartTime = undefined;
    state.ignitionOffSince = undefined;
    return;
  }

  if (movement === false && currentIgnition !== false) {
    if (!state.idleStartTime) state.idleStartTime = currentTimestamp;
  }

  // Stationary with the ignition off: start the grace period, but only once —
  // a flag that drops and recovers must not keep restarting the clock.
  if (currentIgnition === false) {
    if (!state.idleStartTime) state.idleStartTime = currentTimestamp;
    if (!state.ignitionOffSince) state.ignitionOffSince = currentTimestamp;
  } else if (currentIgnition === true) {
    state.ignitionOffSince = undefined;
  }
}
