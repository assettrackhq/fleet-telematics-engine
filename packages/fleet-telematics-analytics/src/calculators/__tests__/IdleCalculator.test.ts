import { describe, expect, it } from 'vitest';
import type { IdleState } from '../../types/index.js';
import { IdleCalculator } from '../IdleCalculator.js';
import { makeMessage } from './helpers.js';

describe('IdleCalculator', () => {
  it('emits IDLE_START after timeout and IDLE_END when moving', () => {
    const calculator = new IdleCalculator();
    let state = calculator.getInitialState();

    const startTime = new Date('2024-01-01T00:00:00Z');
    let result = calculator.process(
      makeMessage({ timestamp: startTime, ignition: true, speed: 0 }),
      'vehicle-1',
      state
    );
    state = result.newState as IdleState;

    const idleStartTime = new Date(startTime.getTime() + 5 * 60 * 1000);
    result = calculator.process(
      makeMessage({ timestamp: idleStartTime, ignition: true, speed: 0 }),
      'vehicle-1',
      state
    );
    expect(result.events[0]?.type).toBe('IDLE_START');
    state = result.newState as IdleState;

    const endTime = new Date(startTime.getTime() + 5 * 60 * 1000 + 30_000);
    result = calculator.process(
      makeMessage({ timestamp: endTime, ignition: true, speed: 10 }),
      'vehicle-1',
      state
    );

    expect(result.events[0]?.type).toBe('IDLE_END');
    expect(result.events[0]?.data).toMatchObject({
      duration: 330,
    });
    expect((result.newState as IdleState).isIdle).toBe(false);
  });
});
