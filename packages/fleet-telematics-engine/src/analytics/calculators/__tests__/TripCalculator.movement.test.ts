import { describe, expect, it } from 'vitest';
import type { TripState } from '../../types/index.js';
import { TripCalculator } from '../TripCalculator.js';
import { makeMessage } from './helpers.js';

describe('TripCalculator', () => {
  it('skips TRIP_START and TRIP_END when trip is too short', () => {
    const calculator = new TripCalculator();
    let state = calculator.getInitialState();
    state.lastIgnition = false;

    const startTime = new Date('2024-01-01T00:00:00Z');
    let result = calculator.process(
      makeMessage({ timestamp: startTime, ignition: true, speed: 0, lat: 40, lon: -74 }),
      'vehicle-1',
      state
    );
    state = result.newState as TripState;

    const stoppedAt = new Date(startTime.getTime() + 30_000);
    result = calculator.process(
      makeMessage({ timestamp: stoppedAt, ignition: false, speed: 0, lat: 40, lon: -74 }),
      'vehicle-1',
      state
    );
    state = result.newState as TripState;

    const endTime = new Date(stoppedAt.getTime() + 60_000);
    result = calculator.process(
      makeMessage({ timestamp: endTime, ignition: false, speed: 0, lat: 40, lon: -74 }),
      'vehicle-1',
      state
    );

    expect(result.events.some((event) => event.type === 'TRIP_START')).toBe(false);
    expect(result.events.some((event) => event.type === 'TRIP_END')).toBe(false);
    expect((result.newState as TripState).inTrip).toBe(false);
  });

  describe('what does not count as going somewhere', () => {
    /**
     * Creeping, in `steps` legs of about 78 m every 30 seconds. Returns every
     * event of the run: each `process` reports only its own, and the start —
     * when it comes at all — comes on the leg that crosses the minimum.
     */
    const creep = (steps: number) => {
      const calculator = new TripCalculator();
      const state = calculator.getInitialState();
      state.lastIgnition = false;

      const start = new Date('2024-01-01T08:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: start, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      const events = [...result.events];

      for (let step = 1; step <= steps; step += 1) {
        result = calculator.process(
          makeMessage({
            timestamp: new Date(start.getTime() + step * 30_000),
            ignition: true,
            speed: 9,
            lat: 40 + step * 0.0007,
            lon: -74,
          }),
          'vehicle-1',
          result.newState as TripState
        );
        events.push(...result.events);
      }

      return events;
    };

    it('does not open a trip on GPS drift around a parked vehicle', () => {
      // Ignition on, every speed reading zero, and the fix wandering about
      // 120 m per sample: four minutes and half a kilometre of nothing.
      const calculator = new TripCalculator();
      const state = calculator.getInitialState();
      state.lastIgnition = false;

      const start = new Date('2024-01-01T07:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: start, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      const events = [...result.events];

      for (let step = 1; step <= 8; step += 1) {
        result = calculator.process(
          makeMessage({
            timestamp: new Date(start.getTime() + step * 30_000),
            ignition: true,
            speed: 0,
            lat: 40 + (step % 2) * 0.0011,
            lon: -74,
          }),
          'vehicle-1',
          result.newState as TripState
        );
        events.push(...result.events);
      }

      expect((result.newState as TripState).totalDistance).toBeGreaterThan(0.3);
      expect(events.filter((e) => e.type === 'TRIP_START')).toHaveLength(0);
    });

    it('does not open a trip for a vehicle that shuffles about without leaving', () => {
      // Three legs: ninety seconds, well past the minimum duration, and about
      // 234 m — well short of the minimum distance.
      expect(creep(3).filter((e) => e.type === 'TRIP_START')).toHaveLength(0);
    });

    it('opens one as soon as the same crawl actually covers the distance', () => {
      // The fourth leg crosses 300 m, and that is where the trip begins.
      expect(creep(6).filter((e) => e.type === 'TRIP_START')).toHaveLength(1);
    });

    /**
     * The case the sustained-movement fallback exists for: a tracker reporting
     * the vehicle's own speed while its fix sits on one coordinate. There is no
     * distance to hold it to, so movement still decides.
     */
    it('still opens a trip when there is no distance to judge by', () => {
      const calculator = new TripCalculator();
      const state = calculator.getInitialState();
      state.lastIgnition = false;

      const start = new Date('2024-01-01T09:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: start, ignition: true, speed: 0, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );

      for (const offset of [30_000, 70_000]) {
        result = calculator.process(
          makeMessage({
            timestamp: new Date(start.getTime() + offset),
            ignition: true,
            speed: 40,
            lat: 40,
            lon: -74,
          }),
          'vehicle-1',
          result.newState as TripState
        );
      }

      expect(result.events.filter((e) => e.type === 'TRIP_START')).toHaveLength(1);
    });
  });
});
