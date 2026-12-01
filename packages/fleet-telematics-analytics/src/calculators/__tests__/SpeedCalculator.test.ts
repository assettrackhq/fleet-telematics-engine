import { describe, expect, it } from 'vitest';
import type { SpeedState } from '../../types/index.js';
import { SpeedCalculator } from '../SpeedCalculator.js';
import { makeMessage } from './helpers.js';

describe('SpeedCalculator', () => {
  it('emits SPEEDING_START after minimum duration and SPEEDING_END with max speed tracking', () => {
    const calculator = new SpeedCalculator();
    let state = calculator.getInitialState();

    const startTime = new Date('2024-01-01T00:00:00Z');
    let result = calculator.process(
      makeMessage({ timestamp: startTime, speed: 100, lat: 40, lon: -74 }),
      'vehicle-1',
      state
    );
    expect(result.events).toHaveLength(0);
    state = result.newState as SpeedState;

    const midTime = new Date(startTime.getTime() + 5_000);
    result = calculator.process(
      makeMessage({ timestamp: midTime, speed: 120, lat: 40.001, lon: -74 }),
      'vehicle-1',
      state
    );
    expect(result.events).toHaveLength(0);
    state = result.newState as SpeedState;

    const confirmTime = new Date(startTime.getTime() + 12_000);
    result = calculator.process(
      makeMessage({ timestamp: confirmTime, speed: 95, lat: 40.002, lon: -74 }),
      'vehicle-1',
      state
    );
    expect(result.events[0]?.type).toBe('SPEEDING_START');
    state = result.newState as SpeedState;

    const endTime = new Date(startTime.getTime() + 20_000);
    result = calculator.process(
      makeMessage({ timestamp: endTime, speed: 80, lat: 40.002, lon: -74 }),
      'vehicle-1',
      state
    );

    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.type).toBe('SPEEDING_END');
    expect(result.events[0]?.data).toMatchObject({
      duration: 20,
      maxSpeed: 120,
      endSpeed: 80,
    });
    expect((result.newState as SpeedState).isSpeeding).toBe(false);
  });

  describe('timestamp handling', () => {
    it('SPEEDING_START timestamp equals the time speeding started', () => {
      const calculator = new SpeedCalculator();
      let state = calculator.getInitialState();

      const speedingStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: speedingStartTime, speed: 100, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as SpeedState;

      // After minimum duration, SPEEDING_START should be emitted
      const confirmTime = new Date(speedingStartTime.getTime() + 12_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, speed: 100, lat: 40.001, lon: -74 }),
        'vehicle-1',
        state
      );

      const startEvent = result.events.find((e) => e.type === 'SPEEDING_START');
      expect(startEvent).toBeTruthy();
      // SPEEDING_START timestamp should be when speeding started
      expect(startEvent?.timestamp).toEqual(speedingStartTime);
    });

    it('SPEEDING_END timestamp equals end time, startTimestamp in data equals start time', () => {
      const calculator = new SpeedCalculator();
      let state = calculator.getInitialState();

      const speedingStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: speedingStartTime, speed: 100, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as SpeedState;

      // Confirm speeding
      const confirmTime = new Date(speedingStartTime.getTime() + 12_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, speed: 110, lat: 40.001, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as SpeedState;

      // End speeding
      const speedingEndTime = new Date(speedingStartTime.getTime() + 30_000);
      result = calculator.process(
        makeMessage({ timestamp: speedingEndTime, speed: 70, lat: 40.002, lon: -74 }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'SPEEDING_END');
      expect(endEvent).toBeTruthy();

      // Main timestamp should be END time (when speeding ended)
      expect(endEvent?.timestamp).toEqual(speedingEndTime);

      // startTimestamp in data should be START time
      expect(endEvent?.data.startTimestamp).toBe(speedingStartTime.toISOString());

      // Verify they are different (end > start)
      expect(endEvent?.timestamp.getTime()).toBeGreaterThan(
        new Date(endEvent?.data.startTimestamp as string).getTime()
      );
    });

    it('SPEEDING_END duration matches difference between end and start timestamps', () => {
      const calculator = new SpeedCalculator();
      let state = calculator.getInitialState();

      const speedingStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: speedingStartTime, speed: 100, lat: 40, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as SpeedState;

      const confirmTime = new Date(speedingStartTime.getTime() + 12_000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, speed: 110, lat: 40.001, lon: -74 }),
        'vehicle-1',
        state
      );
      state = result.newState as SpeedState;

      // End speeding exactly 25 seconds after start
      const speedingEndTime = new Date(speedingStartTime.getTime() + 25_000);
      result = calculator.process(
        makeMessage({ timestamp: speedingEndTime, speed: 70, lat: 40.002, lon: -74 }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'SPEEDING_END');
      const startTs = new Date(endEvent?.data.startTimestamp as string);
      const endTs = endEvent?.timestamp;
      const calculatedDuration = Math.round((endTs!.getTime() - startTs.getTime()) / 1000);

      expect(endEvent?.data.duration).toBe(calculatedDuration);
      expect(endEvent?.data.duration).toBe(25); // 25 seconds
    });
  });
});
