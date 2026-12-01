import { describe, expect, it } from 'vitest';
import type { FuelState } from '../../types/index.js';
import { FuelCalculator } from '../FuelCalculator.js';
import { makeMessage } from './helpers.js';

describe('FuelCalculator', () => {
  it('detects fuel fill events from sustained increases', () => {
    const calculator = new FuelCalculator();
    let state = calculator.getInitialState();
    const events: Array<{ type: string; data: Record<string, unknown> }> = [];

    const startTime = new Date('2024-01-01T00:00:00Z');
    const levels = [50, 50, 50, 60, 60, 60];

    levels.forEach((level, index) => {
      const result = calculator.process(
        makeMessage({
          timestamp: new Date(startTime.getTime() + index * 60_000),
          fuelLevel: level,
        }),
        'vehicle-1',
        state
      );
      events.push(...result.events);
      state = result.newState as FuelState;
    });

    const fillEvent = events.find((event) => event.type === 'FUEL_FILL');
    expect(fillEvent).toBeTruthy();
    expect(fillEvent?.data).toMatchObject({
      fillAmount: expect.any(Number),
    });
    expect((fillEvent?.data.fillAmount as number) >= 5).toBe(true);
  });

  it('detects sudden fuel drains', () => {
    const calculator = new FuelCalculator();
    let state = calculator.getInitialState();
    const events: Array<{ type: string; data: Record<string, unknown> }> = [];

    const startTime = new Date('2024-01-01T00:00:00Z');
    const levels = [60, 60, 60, 50, 50, 50];

    levels.forEach((level, index) => {
      const result = calculator.process(
        makeMessage({
          timestamp: new Date(startTime.getTime() + index * 60_000),
          fuelLevel: level,
        }),
        'vehicle-1',
        state
      );
      events.push(...result.events);
      state = result.newState as FuelState;
    });

    const drainEvent = events.find((event) => event.type === 'FUEL_DRAIN');
    expect(drainEvent).toBeTruthy();
    expect(drainEvent?.data).toMatchObject({
      drainType: 'sudden',
      drainAmount: expect.any(Number),
    });
    expect((drainEvent?.data.drainAmount as number) >= 5).toBe(true);
  });
});
