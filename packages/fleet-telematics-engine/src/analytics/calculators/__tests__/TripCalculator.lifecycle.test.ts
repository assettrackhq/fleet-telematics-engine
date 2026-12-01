import { describe, expect, it } from 'vitest';
import type { TripState } from '../../types/index.js';
import { TripCalculator } from '../TripCalculator.js';
import { makeMessage } from './helpers.js';

describe('TripCalculator', () => {
  it('emits TRIP_START after minimum duration when ignition turns on', () => {
    const calculator = new TripCalculator();
    const state = calculator.getInitialState();
    state.lastIgnition = false;

    const timestamp = new Date('2024-01-01T00:00:00Z');
    let result = calculator.process(
      makeMessage({ timestamp, ignition: true, speed: 0, lat: 40, lon: -74 }),
      'vehicle-1',
      state
    );
    expect(result.events).toHaveLength(0);

    const midTime = new Date(timestamp.getTime() + 30_000);
    result = calculator.process(
      makeMessage({ timestamp: midTime, ignition: true, speed: 10, lat: 40, lon: -74 }),
      'vehicle-1',
      result.newState as TripState
    );
    expect(result.events).toHaveLength(0);

    const confirmTime = new Date(timestamp.getTime() + 70_000);
    result = calculator.process(
      makeMessage({ timestamp: confirmTime, ignition: true, speed: 10, lat: 40, lon: -74 }),
      'vehicle-1',
      result.newState as TripState
    );

    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.type).toBe('TRIP_START');
    expect(result.events[0]?.data).toMatchObject({
      startReason: 'ignition_on',
      ignition: true,
      speed: 0,
    });
    expect((result.newState as TripState).inTrip).toBe(true);
  });

  // A single ignition-off sample no longer closes a trip: the flag flickers,
  // and acting on the first one split continuous journeys into fragments. It
  // must stay off, with the vehicle stationary, for the grace period.
  it('emits TRIP_END once the ignition has stayed off for the grace period', () => {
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

    const movingTime = new Date(startTime.getTime() + 30_000);
    result = calculator.process(
      makeMessage({
        timestamp: movingTime,
        ignition: true,
        speed: 30,
        lat: 40.001,
        lon: -74,
      }),
      'vehicle-1',
      state
    );
    state = result.newState as TripState;

    const confirmTime = new Date(startTime.getTime() + 70_000);
    result = calculator.process(
      makeMessage({
        timestamp: confirmTime,
        ignition: true,
        speed: 30,
        lat: 40.002,
        lon: -74,
      }),
      'vehicle-1',
      state
    );
    state = result.newState as TripState;

    const stoppedAt = new Date(startTime.getTime() + 90_000);
    result = calculator.process(
      makeMessage({ timestamp: stoppedAt, ignition: false, speed: 0, lat: 40.001, lon: -74 }),
      'vehicle-1',
      state
    );
    state = result.newState as TripState;

    // Still open — one sample proves nothing.
    expect(result.events.some((event) => event.type === 'TRIP_END')).toBe(false);
    expect(state.inTrip).toBe(true);

    const confirmedAt = new Date(stoppedAt.getTime() + 60_000);
    result = calculator.process(
      makeMessage({ timestamp: confirmedAt, ignition: false, speed: 0, lat: 40.001, lon: -74 }),
      'vehicle-1',
      state
    );

    const endEvent = result.events.find((event) => event.type === 'TRIP_END');
    expect(endEvent).toBeTruthy();
    expect(endEvent?.data).toMatchObject({ endReason: 'ignition_off' });
    // Dated when the vehicle stopped, not when we became sure of it, so the
    // minute spent confirming is not billed to the trip.
    expect(endEvent?.timestamp).toEqual(stoppedAt);
    expect(endEvent?.data.startTimestamp).toBe(startTime.toISOString());
    expect(endEvent?.data.duration).toBe(90);
    expect((result.newState as TripState).inTrip).toBe(false);
  });

  it('keeps the trip open when the ignition flag drops while the vehicle moves', () => {
    // A recorded case: a vehicle doing 11 km/h reported ignition 0
    // with 28 V on the bus. Ending there cut one 3h44m journey into five.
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

    for (const offsetSeconds of [30, 70, 110]) {
      result = calculator.process(
        makeMessage({
          timestamp: new Date(startTime.getTime() + offsetSeconds * 1000),
          ignition: true,
          speed: 30,
          lat: 40 + offsetSeconds / 10_000,
          lon: -74,
        }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;
    }

    // The flag drops for two samples while the vehicle is clearly still moving.
    for (const offsetSeconds of [150, 190]) {
      result = calculator.process(
        makeMessage({
          timestamp: new Date(startTime.getTime() + offsetSeconds * 1000),
          ignition: false,
          speed: 11,
          lat: 40 + offsetSeconds / 10_000,
          lon: -74,
        }),
        'vehicle-1',
        state
      );
      state = result.newState as TripState;
      expect(result.events.some((event) => event.type === 'TRIP_END')).toBe(false);
    }

    expect(state.inTrip).toBe(true);
  });
});
