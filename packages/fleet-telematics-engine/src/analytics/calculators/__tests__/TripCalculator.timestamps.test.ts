import { describe, expect, it } from 'vitest';
import type { TripState } from '../../types/index.js';
import { TripCalculator } from '../TripCalculator.js';
import { makeMessage } from './helpers.js';

describe('TripCalculator', () => {
  describe('timestamp handling', () => {
    it('TRIP_START timestamp equals the time trip started', () => {
      const calculator = new TripCalculator();
      const state = calculator.getInitialState();
      state.lastIgnition = false;

      const tripStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: tripStartTime, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );

      // Move to trigger trip. Two steps of 0.002 degrees — about 222 m each,
      // inside the per-leg plausibility guard and past `minTripDistanceKm`
      // between them. It used to cover half that and open a trip on sustained
      // movement alone, which is the thing that let yard manoeuvring count.
      const moveTime = new Date(tripStartTime.getTime() + 30_000);
      result = calculator.process(
        makeMessage({ timestamp: moveTime, ignition: true, speed: 20, lat: 40.002, lon: -74 }),
        'vehicle-1',
        result.newState as TripState
      );

      // Confirm trip after min duration
      const confirmTime = new Date(tripStartTime.getTime() + 70_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 20, lat: 40.004, lon: -74 }),
        'vehicle-1',
        result.newState as TripState
      );

      const startEvent = result.events.find((e) => e.type === 'TRIP_START');
      expect(startEvent).toBeTruthy();
      // TRIP_START timestamp should be when trip started
      expect(startEvent?.timestamp).toEqual(tripStartTime);
    });
  });
});
