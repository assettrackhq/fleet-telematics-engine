import type { NormalizedMessage } from '../../../ingest/index.js';
import type { TripState } from '../../types/index.js';
import type { readTripInputs } from './detection.js';
import { updatePositionMetrics, updateSpeedMetrics } from './metrics.js';

/** What one in-trip message adds: moving time, speed, distance, the private-use reading. */
export function accumulateTripMessage(
  tripState: TripState,
  message: NormalizedMessage,
  inputs: ReturnType<typeof readTripInputs>,
  privateReading: unknown,
  calculateDistance: (lat1: number, lon1: number, lat2: number, lon2: number) => number
): void {
  const { speed: currentSpeed, movement } = inputs;
  const currentTimestamp = message.timestamp;
  // Time actually spent moving. Distance alone cannot gate a trip: devices
  // that send no odometer would never accumulate any.
  if (movement === true && tripState.lastTimestamp) {
    const delta = currentTimestamp.getTime() - tripState.lastTimestamp.getTime();
    if (delta > 0 && delta <= 5 * 60 * 1000) {
      tripState.movingMs = (tripState.movingMs ?? 0) + delta;
      tripState.speedMsSum = (tripState.speedMsSum ?? 0) + (currentSpeed ?? 0) * delta;
    }
  }
  if (typeof currentSpeed === 'number') tripState.speedReported = true;
  updateSpeedMetrics(tripState, currentSpeed);
  updatePositionMetrics(
    tripState,
    message,
    currentTimestamp,
    currentSpeed,
    inputs.hasValidPosition,
    calculateDistance
  );
  if (typeof privateReading === 'boolean') {
    tripState.privateSeen = (tripState.privateSeen ?? 0) + 1;
    tripState.privateOn = (tripState.privateOn ?? 0) + (privateReading ? 1 : 0);
  }
}
