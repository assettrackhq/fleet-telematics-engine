import type { NormalizedMessage } from '../../../ingest/index.js';
import type { TripState } from '../../types/index.js';

type DistanceFn = (lat1: number, lon1: number, lat2: number, lon2: number) => number;

export function updateSpeedMetrics(
  state: TripState,
  currentSpeed: number | null | undefined
): void {
  if (typeof currentSpeed === 'number' && currentSpeed > 0) {
    state.speedSum += currentSpeed;
    state.speedCount += 1;
    if (currentSpeed > state.speedMax) {
      state.speedMax = currentSpeed;
    }
  }
}

/**
 * Average speed while the vehicle was moving, weighted by how long each reading
 * stood rather than by how many readings there were.
 *
 * The sample average measures 6% to 21% high on every vehicle of a truck
 * fleet: trackers send far more often at speed than crawling, so the fast
 * moments are counted many times over. A trip whose state holds no integrated
 * sum falls back to the sample average rather than reporting nothing.
 */
export function averageMovingSpeed(state: TripState): number {
  const movingMs = state.movingMs ?? 0;
  const speedMsSum = state.speedMsSum;

  if (typeof speedMsSum === 'number' && movingMs > 0) {
    return Math.round((speedMsSum / movingMs) * 10) / 10;
  }

  return state.speedCount > 0 ? Math.round((state.speedSum / state.speedCount) * 10) / 10 : 0;
}

export function updatePositionMetrics(
  state: TripState,
  message: NormalizedMessage,
  currentTimestamp: Date,
  currentSpeed: number | null | undefined,
  hasValidPosition: boolean,
  calculateDistance: DistanceFn
): void {
  if (!hasValidPosition) {
    return;
  }

  const lastPoint = state.lastPoint;

  if (lastPoint) {
    const distance = calculateDistance(lastPoint.lat, lastPoint.lon, message.lat!, message.lon!);

    const timeDeltaHours =
      (currentTimestamp.getTime() - lastPoint.timestamp.getTime()) / (1000 * 60 * 60);
    const reportedSpeed = currentSpeed ?? 0;
    const maxPossibleDistance = Math.max(reportedSpeed * timeDeltaHours * 1.5, 5);

    if (distance <= maxPossibleDistance) {
      state.totalDistance += distance;
    }
  }

  state.lastPoint = {
    lat: message.lat!,
    lon: message.lon!,
    timestamp: currentTimestamp,
  };
  state.pointCount += 1;
}
