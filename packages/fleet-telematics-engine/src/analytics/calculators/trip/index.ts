import type { NormalizedMessage } from '../../../ingest/index.js';
import { DEFAULT_TRIP_PROFILE } from '../../analysis-config/tripProfile.js';
import type { CalculatorResult, Event, TripState } from '../../types/index.js';
import { BaseCalculator } from '../BaseCalculator.js';
import { accumulateTripMessage } from './accumulate.js';
import { readTripInputs } from './detection.js';
import { beginTrip, endTrip } from './lifecycle.js';
import {
  emitTripStartIfReady,
  getStartReason,
  rehydrateTripState,
  shouldStartTrip,
} from './segments.js';
import { checkTripEnd, updateIdleState } from './stops.js';
import type { TripThresholds } from './types.js';

/**
 * The private-use sensor's reading for this message (#115), put on the state
 * by the pipeline for one call and never kept: the calculator strips it.
 */
export const TRIP_PRIVATE_KEY = 'tripPrivateUse';

export class TripCalculator extends BaseCalculator {
  readonly name = 'trip';

  /**
   * What counts as a trip, for this vehicle.
   *
   * These were a hardcoded field, and at a 5 km/h stop threshold a lorry
   * crawling through city traffic counted as idle, its journey was closed
   * mid-route, and 59% of recorded trips came out shorter than the minimum
   * distance. The defaults are unchanged, so a unit that configures nothing
   * behaves exactly as before; see services/analysis-config for the ladder
   * that overrides them per organisation, group and unit (#115).
   */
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
    const { [TRIP_PRIVATE_KEY]: privateReading, ...rest } = state;
    const tripState = rest as TripState;
    const events: Event[] = [];
    const createEvent = this.createEvent.bind(this);

    // Per-vehicle thresholds ride on the state: the calculator is a singleton
    // in a registry, so the resolved profile cannot arrive through the
    // constructor. Absent one, the shipped defaults apply.
    const thresholds =
      (tripState.configThresholds as TripThresholds | undefined) ?? this.thresholds;

    const currentTimestamp = message.timestamp;

    if (tripState.lastTimestamp && currentTimestamp.getTime() < tripState.lastTimestamp.getTime()) {
      return { newState: tripState, events };
    }

    if (tripState.tripStart && currentTimestamp.getTime() < tripState.tripStart.getTime()) {
      return { newState: tripState, events };
    }

    // A silence longer than the unit allows ends the trip where the messages
    // stopped (#115); whatever comes after is judged as a fresh start.
    const maxGapMs = thresholds.maxGapMs ?? 0;
    const last = tripState.lastTimestamp;
    if (
      maxGapMs > 0 &&
      tripState.inTrip &&
      last &&
      currentTimestamp.getTime() - last.getTime() > maxGapMs
    ) {
      endTrip(
        tripState,
        vehicleId,
        {
          endedAt: last,
          decidedAt: last,
          reason: 'gps_gap',
          fallback: { lat: message.lat, lon: message.lon },
        },
        events,
        thresholds,
        createEvent
      );
      tripState.lastMovement = undefined;
      tripState.lastIgnition = undefined;
    }

    const inputs = readTripInputs(
      message,
      tripState,
      thresholds,
      this.isValidPosition(message),
      this.calculateDistance.bind(this)
    );
    const { ignition: currentIgnition, speed: currentSpeed, movement } = inputs;

    if (!tripState.inTrip && shouldStartTrip(tripState, currentIgnition, movement)) {
      beginTrip(
        tripState,
        message,
        currentIgnition,
        currentSpeed,
        getStartReason(tripState, currentIgnition, movement),
        inputs.hasValidPosition
      );
    }

    if (tripState.inTrip) {
      accumulateTripMessage(
        tripState,
        message,
        inputs,
        privateReading,
        this.calculateDistance.bind(this)
      );

      emitTripStartIfReady(tripState, vehicleId, currentTimestamp, events, thresholds, createEvent);

      // Timers first: the end check reads them, so updating them afterwards
      // would decide on state one sample stale.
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
        // The trip ended when the vehicle stopped; `currentTimestamp` is merely
        // when that became certain. Using it would pad every trip with the wait.
        endTrip(
          tripState,
          vehicleId,
          {
            endedAt: tripEndResult.endedAt ?? currentTimestamp,
            decidedAt: currentTimestamp,
            reason: tripEndResult.reason,
            fallback: { lat: message.lat, lon: message.lon },
          },
          events,
          thresholds,
          createEvent
        );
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

    return { newState: tripState, events };
  }
}

export const tripCalculator = new TripCalculator();
