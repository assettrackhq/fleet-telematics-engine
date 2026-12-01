import { describe, expect, it } from 'vitest';
import type { TripState } from '../../types/index.js';
import { DEFAULT_TRIP_PROFILE } from '../../analysis-config/defaults.js';
import { TripCalculator } from '../TripCalculator.js';
import { makeMessage } from './helpers.js';

/**
 * The configured thresholds must actually reach the state machine.
 *
 * Plumbing that type-checks is not plumbing that works: the profile arrives on
 * the state rather than through the constructor, because the calculator is a
 * singleton in a registry, and a wire that silently goes nowhere would leave
 * every fleet on the defaults while the settings page claimed otherwise.
 */
describe('trip thresholds from a resolved profile', () => {
  const calculator = new TripCalculator();

  /** Run a vehicle that stops for `stopMinutes` and report whether the trip survived. */
  function tripSurvivesStop(stopMinutes: number, configThresholds?: typeof DEFAULT_TRIP_PROFILE) {
    const start = new Date('2024-01-01T00:00:00Z');
    let state = calculator.getInitialState() as TripState;
    state.lastIgnition = false;
    if (configThresholds) state.configThresholds = configThresholds;

    const step = (minutes: number, speed: number, lon: number) => {
      const result = calculator.process(
        makeMessage({
          timestamp: new Date(start.getTime() + minutes * 60_000),
          ignition: true,
          speed,
          lat: 40,
          lon,
        }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;
      if (configThresholds) state.configThresholds = configThresholds;
      return result.events;
    };

    step(0, 0, -74);
    step(2, 40, -73.99);
    step(4, 40, -73.98);
    // The vehicle stops. This sample is what starts the idle clock; the timeout
    // can only be observed on a later sample, so the stop needs two.
    step(5, 0, -73.98);
    step(5 + stopMinutes, 0, -73.98);

    return state.inTrip === true;
  }

  it('closes a trip on a long stop with the shipped defaults', () => {
    // Default idleTimeoutMs is 10 minutes, so a 20-minute stop ends the trip.
    expect(tripSurvivesStop(20)).toBe(false);
  });

  it('keeps the trip open when the fleet configures a longer idle timeout', () => {
    // A refrigerated van idles because the load requires it. Same telemetry,
    // same calculator, different answer — which is the point of the profile.
    const reefer = { ...DEFAULT_TRIP_PROFILE, idleTimeoutMs: 60 * 60 * 1000 };
    expect(tripSurvivesStop(20, reefer)).toBe(true);
  });
});
