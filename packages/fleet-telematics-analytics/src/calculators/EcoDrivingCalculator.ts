import { REFUEL_STEP_LITERS as SHARED_REFUEL_STEP_LITERS } from '../constants/fuel.js';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, EcoState, Event } from '../types/index.js';
import type { ScoringProfile } from '../analysis-config/defaults.js';
import { DEFAULT_SCORING_PROFILE } from '../analysis-config/defaults.js';
import { computeEcoScore } from '../eco/EcoScoringEngine.js';
import { BaseCalculator } from './BaseCalculator.js';
import { accumulateEco } from './ecoAccumulate.js';
import { buildTripMetrics } from './ecoMetrics.js';
import { freshTripState, resetTripState } from './ecoTripState.js';

/**
 * EcoDrivingCalculator
 *
 * Accumulates per-trip eco-driving metrics at ingest time and, on TRIP_END,
 * computes a 0–100 EcoScore + breakdown and decorates the TRIP_END event with
 * `ecoScore` / `ecoBreakdown` (persisted onto the Event row by saveEvents).
 *
 * REGISTRY ORDERING: this calculator MUST run LAST, after trip / speed / idle /
 * fuel / harsh, because it reads the events those calculators emit for the SAME
 * message via `priorEvents`:
 *   - HARSH_ACCELERATION / HARSH_BRAKING / HARSH_CORNERING counts are REUSED
 *     (not re-detected) from the HarshEventCalculator output.
 *   - TRIP_END from the TripCalculator triggers score computation; TRIP_START
 *     resets accumulation. This guarantees the eco trip window matches the
 *     authoritative trip boundaries.
 *
 * Idling, speeding excess, fuel consumption and RPM are accumulated directly
 * from the normalized message (speed, fuelLevel already in liters, rawData RPM).
 * State is persisted per device like every other calculator (batched, no
 * per-message Redis).
 */
export class EcoDrivingCalculator extends BaseCalculator {
  readonly name = 'eco';

  private readonly IDLE_SPEED_THRESHOLD = 5; // km/h, matches IdleCalculator
  // Fallback speeding threshold (km/h) used only when no per-vehicle speedLimit
  // is injected. Matches the SpeedCalculator default so the two stay aligned.
  private readonly DEFAULT_SPEEDING_THRESHOLD = 90;
  private readonly MAX_SAMPLE_GAP_SEC = 600; // ignore gaps > 10 min for time accrual
  /** An upward step this large is a refill, not the sensor moving. Matches FuelCalculator. */
  private readonly REFUEL_STEP_LITERS = SHARED_REFUEL_STEP_LITERS;
  /**
   * Readings taken at each end of the trip, so one spike cannot become the
   * baseline the whole trip is measured against. Three matches the window the
   * FuelCalculator smooths over. The two ends must not overlap, so the width
   * actually used is capped at half the readings available.
   */
  private readonly FUEL_ENDPOINT_SAMPLES = 3;
  /**
   * Share of a trip's messages that must carry a fuel reading before the trip
   * is scored on fuel. These trackers report a level in barely a third of their
   * messages, and three scattered readings across a 40 km run measure nothing.
   */
  private readonly MIN_FUEL_COVERAGE = 0.5;

  getInitialState(): EcoState {
    return freshTripState(false);
  }

  rehydrateState(state: Record<string, unknown>): EcoState {
    const s = state as EcoState;
    return {
      ...s,
      tripStart: this.toDate(s.tripStart),
      lastTimestamp: this.toDate(s.lastTimestamp),
    };
  }

  process(
    message: NormalizedMessage,
    _vehicleId: string,
    state: Record<string, unknown>,
    priorEvents: Event[] = []
  ): CalculatorResult {
    const eco = state as EcoState;
    const events: Event[] = [];
    const ts = message.timestamp;

    // How this fleet judges a driver. Injected onto the state by the pipeline,
    // the way the trip thresholds are; absent means the shipped defaults, which
    // is what every fleet was scored by before profiles existed.
    const profile = (eco.configScoring as ScoringProfile | undefined) ?? DEFAULT_SCORING_PROFILE;

    // Out-of-order guard (mirrors trip/idle calculators).
    if (eco.lastTimestamp && ts.getTime() < eco.lastTimestamp.getTime()) {
      return { newState: eco, events };
    }

    const tripStarted = priorEvents.some((e) => e.type === 'TRIP_START');
    const tripEndEvent = priorEvents.find((e) => e.type === 'TRIP_END');

    // A TRIP_START in this message opens a fresh accumulation window.
    if (tripStarted) {
      resetTripState(eco, message);
    }

    if (eco.inTrip) {
      // The accumulation itself lives in `ecoAccumulate.ts`.
      accumulateEco(eco, message, priorEvents, profile.rpm.overRevRpm, {
        idleSpeedThreshold: this.IDLE_SPEED_THRESHOLD,
        defaultSpeedingThreshold: this.DEFAULT_SPEEDING_THRESHOLD,
        maxSampleGapSec: this.MAX_SAMPLE_GAP_SEC,
        refuelStepLiters: this.REFUEL_STEP_LITERS,
        fuelEndpointSamples: this.FUEL_ENDPOINT_SAMPLES,
      });
    }

    // A TRIP_END closes the window: compute score and decorate the event.
    if (tripEndEvent) {
      const metrics = buildTripMetrics(eco, tripEndEvent, message, {
        minFuelCoverage: this.MIN_FUEL_COVERAGE,
        fuelEndpointSamples: this.FUEL_ENDPOINT_SAMPLES,
      });
      const eco0 = computeEcoScore(metrics, profile);
      tripEndEvent.ecoScore = eco0.score;
      tripEndEvent.ecoBreakdown = eco0.breakdown;
      // Mirror score into the event data so downstream consumers that only read
      // event.data still see it (the dedicated columns remain authoritative).
      tripEndEvent.data = {
        ...tripEndEvent.data,
        ecoScore: eco0.score,
        ecoLevel: eco0.level,
      };
      resetTripState(eco, message, false);
    }

    eco.lastTimestamp = ts;
    return { newState: eco, events };
  }
}

export const ecoDrivingCalculator = new EcoDrivingCalculator();
