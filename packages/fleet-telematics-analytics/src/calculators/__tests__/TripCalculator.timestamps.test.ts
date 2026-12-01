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

    it('TRIP_END timestamp equals end time, startTimestamp in data equals start time', () => {
      const calculator = new TripCalculator();
      let state = calculator.getInitialState();
      state.lastIgnition = false;

      const tripStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: tripStartTime, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      // Move
      const moveTime = new Date(tripStartTime.getTime() + 30_000);
      result = calculator.process(
        makeMessage({ timestamp: moveTime, ignition: true, speed: 30, lat: 40.001, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      // Confirm trip
      const confirmTime = new Date(tripStartTime.getTime() + 70_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 30, lat: 40.002, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      // The vehicle stops, then holds still with the ignition off long enough
      // to confirm it. The trip is dated from the stop, not the confirmation.
      const tripEndTime = new Date(tripStartTime.getTime() + 5 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: tripEndTime, ignition: false, speed: 0, lat: 40.003, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      result = calculator.process(
        makeMessage({
          timestamp: new Date(tripEndTime.getTime() + 60_000),
          ignition: false,
          speed: 0,
          lat: 40.003,
          lon: -74,
        }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'TRIP_END');
      expect(endEvent).toBeTruthy();

      expect(endEvent?.timestamp).toEqual(tripEndTime);

      // startTimestamp in data should be START time
      expect(endEvent?.data.startTimestamp).toBe(tripStartTime.toISOString());

      // Verify they are different (end > start)
      expect(endEvent?.timestamp.getTime()).toBeGreaterThan(
        new Date(endEvent?.data.startTimestamp as string).getTime()
      );
    });

    it('TRIP_END duration matches difference between end and start timestamps', () => {
      const calculator = new TripCalculator();
      let state = calculator.getInitialState();
      state.lastIgnition = false;

      const tripStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: tripStartTime, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      const moveTime = new Date(tripStartTime.getTime() + 30_000);
      result = calculator.process(
        makeMessage({ timestamp: moveTime, ignition: true, speed: 30, lat: 40.001, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      const confirmTime = new Date(tripStartTime.getTime() + 70_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 30, lat: 40.002, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      // Stops exactly 3 minutes after start, confirmed a minute later.
      const tripEndTime = new Date(tripStartTime.getTime() + 3 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: tripEndTime, ignition: false, speed: 0, lat: 40.003, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;

      result = calculator.process(
        makeMessage({
          timestamp: new Date(tripEndTime.getTime() + 60_000),
          ignition: false,
          speed: 0,
          lat: 40.003,
          lon: -74,
        }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'TRIP_END');
      const startTs = new Date(endEvent?.data.startTimestamp as string);
      const endTs = endEvent?.timestamp;
      const calculatedDuration = Math.round((endTs!.getTime() - startTs.getTime()) / 1000);

      expect(endEvent?.data.duration).toBe(calculatedDuration);
      expect(endEvent?.data.duration).toBe(180); // 3 minutes in seconds
    });
  });

  /**
   * Measured on a truck fleet: 414 of 670 trips in a week were under a
   * kilometre, 159 of them under 200 m — five minutes at 9 km/h, ending at the
   * address they started from. Manoeuvring on a yard, filed as journeys, and it
   * filled half the trips screen.
   */
});
