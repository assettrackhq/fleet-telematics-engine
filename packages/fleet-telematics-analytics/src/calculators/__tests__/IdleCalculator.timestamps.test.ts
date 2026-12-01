import { describe, expect, it } from 'vitest';
import type { IdleState } from '../../types/index.js';
import { IdleCalculator } from '../IdleCalculator.js';
import { makeMessage } from './helpers.js';

describe('IdleCalculator', () => {
  describe('timestamp handling', () => {
    it('IDLE_START timestamp equals the time idle started', () => {
      const calculator = new IdleCalculator();
      let state = calculator.getInitialState();

      const startTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: startTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      // After 5 minutes, IDLE_START should be emitted
      const confirmTime = new Date(startTime.getTime() + 5 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );

      expect(result.events[0]?.type).toBe('IDLE_START');
      // IDLE_START timestamp should be when idle started
      expect(result.events[0]?.timestamp).toEqual(startTime);
    });

    it('IDLE_END timestamp equals end time, startTimestamp in data equals start time', () => {
      const calculator = new IdleCalculator();
      let state = calculator.getInitialState();

      const idleStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: idleStartTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      // Trigger IDLE_START
      const confirmTime = new Date(idleStartTime.getTime() + 5 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      // End idle by moving
      const idleEndTime = new Date(idleStartTime.getTime() + 10 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: idleEndTime, ignition: true, speed: 20 }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'IDLE_END');
      expect(endEvent).toBeTruthy();

      // Main timestamp should be END time (when idle ended)
      expect(endEvent?.timestamp).toEqual(idleEndTime);

      // startTimestamp in data should be START time
      expect(endEvent?.data.startTimestamp).toBe(idleStartTime.toISOString());

      // Verify they are different
      expect(endEvent?.timestamp.getTime()).toBeGreaterThan(
        new Date(endEvent?.data.startTimestamp as string).getTime()
      );
    });

    it('IDLE_END records where the idle ended, not only where it began', () => {
      const calculator = new IdleCalculator();
      let state = calculator.getInitialState();

      const idleStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({
          timestamp: idleStartTime,
          ignition: true,
          speed: 0,
          lat: 52.2297,
          lon: 21.0122,
        }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      const confirmTime = new Date(idleStartTime.getTime() + 5 * 60 * 1000);
      result = calculator.process(
        makeMessage({
          timestamp: confirmTime,
          ignition: true,
          speed: 0,
          lat: 52.2297,
          lon: 21.0122,
        }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      // Moved while it was idling — a tow, or somebody driving off with it.
      const idleEndTime = new Date(idleStartTime.getTime() + 40 * 60 * 1000);
      result = calculator.process(
        makeMessage({
          timestamp: idleEndTime,
          ignition: true,
          speed: 30,
          lat: 52.4064,
          lon: 16.9252,
        }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'IDLE_END');
      // The event's own position is where the idle started.
      expect(endEvent?.lat).toBe(52.2297);
      expect(endEvent?.data.endLat).toBe(52.4064);
      expect(endEvent?.data.endLon).toBe(16.9252);
    });

    it('IDLE_END duration matches difference between end and start timestamps', () => {
      const calculator = new IdleCalculator();
      let state = calculator.getInitialState();

      const idleStartTime = new Date('2024-01-01T10:00:00Z');
      let result = calculator.process(
        makeMessage({ timestamp: idleStartTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      const confirmTime = new Date(idleStartTime.getTime() + 5 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: confirmTime, ignition: true, speed: 0 }),
        'vehicle-1',
        state
      );
      state = result.newState as IdleState;

      // End idle 7 minutes after start (420 seconds)
      const idleEndTime = new Date(idleStartTime.getTime() + 7 * 60 * 1000);
      result = calculator.process(
        makeMessage({ timestamp: idleEndTime, ignition: true, speed: 20 }),
        'vehicle-1',
        state
      );

      const endEvent = result.events.find((e) => e.type === 'IDLE_END');
      const startTs = new Date(endEvent?.data.startTimestamp as string);
      const endTs = endEvent?.timestamp;
      const calculatedDuration = Math.round((endTs!.getTime() - startTs.getTime()) / 1000);

      expect(endEvent?.data.duration).toBe(calculatedDuration);
      expect(endEvent?.data.duration).toBe(420); // 7 minutes in seconds
    });
  });
});
