import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, FuelState } from '../types/index.js';
import { DEFAULT_FUEL_PROFILE, type FuelProfile } from '../analysis-config/fuelProfile.js';
import { BaseCalculator } from './BaseCalculator.js';
import { detectDrain, detectFill, settleFill } from './fuelEvents.js';
import { getSmoothedLevel, steepestStepDown } from './fuelLevels.js';

/** The key ingest puts the unit's fuel module under; never persisted. */
export const FUEL_CONFIG_KEY = 'configFuel';

/** Readings kept at the shipped window of three; a wider window keeps two of itself. */
export const MIN_HISTORY = 10;

/**
 * FuelCalculator
 *
 * Detects fuel fill and drain events from fuel level changes, on the unit's
 * fuel module (#114): ingest injects the resolved `FuelProfile` under
 * `configFuel` once per batch, and a unit without one runs on the shipped
 * defaults — the constants this class carried before the module existed.
 *
 * Events generated:
 * - FUEL_FILL: Significant fuel increase (refueling)
 * - FUEL_DRAIN: Significant sudden decrease while standing (possible theft)
 *
 * On `maxDrainRateLps`: a forecourt pump does roughly 40 L/min, a 12 V
 * transfer pump 15–40 L/min, a gravity siphon far less, so one litre a second
 * is generous for all of them. Every FUEL_DRAIN a truck fleet produced in one
 * day was above it — 42.9 L in 2 seconds, 53 L in 6, 28.8 L in 60: a
 * float sensor swinging, not a theft. Reported as theft, they teach an
 * operator to ignore the alert, which costs more than the alert is worth.
 */
export class FuelCalculator extends BaseCalculator {
  readonly name = 'fuel';

  getInitialState(): FuelState {
    return {
      fuelHistory: [],
      lastDrainEventTime: undefined,
      lastFillEventTime: undefined,
    };
  }

  rehydrateState(state: Record<string, unknown>): FuelState {
    const s = state as FuelState;
    return {
      ...s,
      lastTimestamp: this.toDate(s.lastTimestamp),
      lastDrainEventTime: this.toDate(s.lastDrainEventTime),
      lastFillEventTime: this.toDate(s.lastFillEventTime),
      fuelHistory: (s.fuelHistory || []).map((h) => ({
        ...h,
        timestamp: this.toDate(h.timestamp) || new Date(),
      })),
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    // The profile rides in on the state for this call only; what is returned,
    // and so what Redis keeps, never carries it.
    const { [FUEL_CONFIG_KEY]: injected, ...rest } = state;
    const p = (injected as FuelProfile | undefined) ?? DEFAULT_FUEL_PROFILE;
    const fuelState = rest as FuelState;
    const events: Event[] = [];
    const done = (): CalculatorResult => ({ newState: fuelState, events });

    // Off: nothing is looked for, and nothing is kept to compare against
    // should it be switched on again later.
    if (!p.enabled) return { newState: this.getInitialState(), events };

    const currentFuel = message.fuelLevel;
    const currentTimestamp = message.timestamp;
    if (currentFuel === null || currentFuel === undefined) return done();
    const stamp = () => {
      fuelState.lastFuelLevel = currentFuel;
      fuelState.lastTimestamp = currentTimestamp;
    };

    const history = fuelState.fuelHistory;
    history.push({ level: currentFuel, timestamp: currentTimestamp });
    const w = p.smoothingWindow;
    while (history.length > Math.max(MIN_HISTORY, 2 * w)) history.shift();

    if (history.length < 2) {
      stamp();
      return done();
    }

    // The latest `w` readings averaged against the `w` before them.
    const previous = history.slice(-2 * w, -w);
    const smoothedCurrent = getSmoothedLevel(history.slice(-w));
    const smoothedPrevious = getSmoothedLevel(
      previous.length > 0 ? previous : history.slice(0, -w)
    );
    const steepestDrop = steepestStepDown(history, (v) => this.toDate(v));
    const createEvent = this.createEvent.bind(this);

    if (smoothedCurrent !== null) {
      const settled = settleFill(
        fuelState,
        vehicleId,
        message,
        smoothedCurrent,
        currentTimestamp,
        p,
        createEvent
      );
      if (settled) events.push(settled);
    }

    if (smoothedCurrent === null || smoothedPrevious === null) {
      stamp();
      return done();
    }

    const change = smoothedCurrent - smoothedPrevious;
    if (Math.abs(change) < p.noiseFilterLiters) {
      stamp();
      return done();
    }

    const c = {
      vehicleId,
      message,
      change,
      smoothedPrevious,
      smoothedCurrent,
      now: currentTimestamp,
    };
    const fill = detectFill(fuelState, c, p, createEvent);
    if (fill.event) events.push(fill.event);
    if (fill.stop) return done();

    const drain = detectDrain(fuelState, c, steepestDrop, p, createEvent);
    if (drain.event) events.push(drain.event);
    if (drain.stop) return done();

    stamp();
    return done();
  }

  /**
   * Get fuel consumption rate (liters per hour)
   */
  calculateConsumptionRate(state: FuelState): number | null {
    if (state.fuelHistory.length < 2) return null;

    const first = state.fuelHistory[0];
    const last = state.fuelHistory[state.fuelHistory.length - 1];

    const fuelUsed = first.level - last.level;
    const timeHours = (last.timestamp.getTime() - first.timestamp.getTime()) / (1000 * 60 * 60);

    if (timeHours <= 0 || fuelUsed < 0) return null;

    return fuelUsed / timeHours;
  }
}

export const fuelCalculator = new FuelCalculator();
