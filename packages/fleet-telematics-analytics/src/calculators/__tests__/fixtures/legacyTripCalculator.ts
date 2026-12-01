/**
 * TripCalculator exactly as it was before trip detection became configurable
 * per unit (#115), comments removed. Frozen: tripDefaults.test.ts holds the
 * calculator of today to the trips this one produced.
 */
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, TripState } from '../../../types/index.js';
import { DEFAULT_TRIP_PROFILE } from '../../../analysis-config/defaults.js';
import { BaseCalculator } from '../../BaseCalculator.js';
import {
  averageMovingSpeed,
  updatePositionMetrics,
  updateSpeedMetrics,
} from '../../trip/metrics.js';
import {
  emitTripStartIfReady,
  rehydrateTripState,
  resolveMovement,
  shouldStartTrip,
} from '../../trip/segments.js';
import { checkTripEnd, updateIdleState } from '../../trip/stops.js';
import type { TripThresholds } from '../../trip/types.js';
import { closeTrip, openTrip } from './legacyTripState.js';

export class LegacyTripCalculator extends BaseCalculator {
  readonly name = 'trip';

  private readonly thresholds: TripThresholds;

  constructor(thresholds: TripThresholds = DEFAULT_TRIP_PROFILE) {
    super();
    this.thresholds = thresholds;
  }

  getInitialState(): TripState {
    return {
      inTrip: false,
      lastPoint: undefined,
      pointCount: 0,
      speedMax: 0,
      speedSum: 0,
      speedCount: 0,
      totalDistance: 0,
    };
  }

  rehydrateState(state: Record<string, unknown>): TripState {
    return rehydrateTripState(state, this.toDate.bind(this));
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const tripState = state as TripState;
    const events: Event[] = [];
    const thresholds =
      (tripState.configThresholds as TripThresholds | undefined) ?? this.thresholds;

    const currentIgnition = message.ignition;
    const currentSpeed = message.speed;
    const currentTimestamp = message.timestamp;
    const hasValidPosition = this.isValidPosition(message);
    const movement = resolveMovement(currentSpeed, message.movement, thresholds.speedThreshold);

    if (tripState.lastTimestamp && currentTimestamp.getTime() < tripState.lastTimestamp.getTime()) {
      return { newState: tripState, events };
    }

    if (tripState.tripStart && currentTimestamp.getTime() < tripState.tripStart.getTime()) {
      return { newState: tripState, events };
    }

    if (!tripState.inTrip) {
      const shouldStart = shouldStartTrip(tripState, currentIgnition, movement);

      if (shouldStart) {
        openTrip(tripState, message, movement, hasValidPosition);
      }
    }

    if (tripState.inTrip) {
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
        hasValidPosition,
        this.calculateDistance.bind(this)
      );

      emitTripStartIfReady(
        tripState,
        vehicleId,
        currentTimestamp,
        events,
        thresholds,
        this.createEvent.bind(this)
      );
      updateIdleState(tripState, movement, currentIgnition, currentTimestamp);

      const tripEndResult = checkTripEnd(
        tripState,
        currentIgnition,
        movement,
        currentTimestamp,
        thresholds.idleTimeoutMs,
        thresholds.ignitionOffGraceMs
      );

      if (tripEndResult.shouldEnd) {
        const endedAt = tripEndResult.endedAt ?? currentTimestamp;
        const tripStartTime = tripState.tripStart?.getTime() ?? endedAt.getTime();
        const tripDurationMs = Math.max(0, endedAt.getTime() - tripStartTime);

        if (!tripState.startEmitted) {
          emitTripStartIfReady(
            tripState,
            vehicleId,
            currentTimestamp,
            events,
            thresholds,
            this.createEvent.bind(this)
          );
        }

        if (tripState.startEmitted) {
          events.push(
            this.createEvent(
              vehicleId,
              'TRIP_END',
              endedAt,
              {
                endReason: tripEndResult.reason,
                duration: Math.round(tripDurationMs / 1000),
                distance: Math.round(tripState.totalDistance * 100) / 100,
                maxSpeed: tripState.speedMax,
                avgSpeed:
                  tripDurationMs > 0
                    ? Math.round((tripState.totalDistance / (tripDurationMs / 3600000)) * 10) / 10
                    : 0,
                avgMovingSpeed: averageMovingSpeed(tripState),
                pointCount: tripState.pointCount,
                endLat: tripState.lastPoint?.lat ?? message.lat,
                endLon: tripState.lastPoint?.lon ?? message.lon,
                startTimestamp: tripState.tripStart?.toISOString(),
              },
              {
                lat: tripState.tripStartLat,
                lon: tripState.tripStartLon,
              }
            )
          );
        }

        closeTrip(tripState);
      }
    }

    tripState.lastIgnition = currentIgnition ?? tripState.lastIgnition;
    if (typeof currentSpeed === 'number') {
      tripState.lastSpeed = currentSpeed;
    }
    if (movement !== null) {
      tripState.lastMovement = movement;
    }
    tripState.lastTimestamp = currentTimestamp;

    return {
      newState: tripState,
      events,
    };
  }
}
