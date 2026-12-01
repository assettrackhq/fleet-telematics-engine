import { describe, expect, it } from 'vitest';
import { DriverCalculator } from '../driver/index.js';
import type { DriverCalcState } from '../driver/types.js';
import { makeMessage } from './helpers.js';

describe('DriverCalculator', () => {
  it('emits no event and keeps prior driver when no driver key present', () => {
    const calculator = new DriverCalculator();
    let state = calculator.getInitialState() as DriverCalcState;

    // First, identify a driver.
    let result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:00:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );
    expect(result.events).toHaveLength(1);
    state = result.newState as DriverCalcState;

    // Next message has no driver key -> no event, active driver unchanged (fallback).
    result = calculator.process(
      makeMessage({ timestamp: new Date('2024-01-01T00:01:00Z') }),
      'vehicle-1',
      state
    );
    expect(result.events).toHaveLength(0);
    expect((result.newState as DriverCalcState).activeDriverId).toBe('driver-a');
  });

  it('emits DRIVER_CHANGED when a driver is first identified', () => {
    const calculator = new DriverCalculator();
    const state = calculator.getInitialState() as DriverCalcState;

    const result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:00:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );

    expect(result.events).toHaveLength(1);
    const event = result.events[0];
    expect(event.type).toBe('DRIVER_CHANGED');
    expect(event.data).toMatchObject({
      fromDriverId: null,
      toDriverId: 'driver-a',
      driverKey: 'KEY-A',
    });
    expect((result.newState as DriverCalcState).activeDriverId).toBe('driver-a');
  });

  it('does not emit when the same driver is seen again', () => {
    const calculator = new DriverCalculator();
    let state = calculator.getInitialState() as DriverCalcState;

    let result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:00:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );
    state = result.newState as DriverCalcState;

    result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:05:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );

    expect(result.events).toHaveLength(0);
    expect((result.newState as DriverCalcState).activeDriverId).toBe('driver-a');
  });

  it('emits DRIVER_CHANGED with fromDriverId when the active driver changes', () => {
    const calculator = new DriverCalculator();
    let state = calculator.getInitialState() as DriverCalcState;

    let result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:00:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );
    state = result.newState as DriverCalcState;

    result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T01:00:00Z'),
        driverKey: 'KEY-B',
        resolvedDriverId: 'driver-b',
      }),
      'vehicle-1',
      state
    );

    expect(result.events).toHaveLength(1);
    expect(result.events[0].type).toBe('DRIVER_CHANGED');
    expect(result.events[0].data).toMatchObject({
      fromDriverId: 'driver-a',
      toDriverId: 'driver-b',
      driverKey: 'KEY-B',
    });
    expect((result.newState as DriverCalcState).activeDriverId).toBe('driver-b');
  });

  it('ignores a key that did not resolve and keeps the prior driver', () => {
    const calculator = new DriverCalculator();
    let state = calculator.getInitialState() as DriverCalcState;

    let result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:00:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      state
    );
    state = result.newState as DriverCalcState;

    // Unknown key (no resolvedDriverId) -> no event, active driver unchanged.
    result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:10:00Z'),
        driverKey: 'KEY-UNKNOWN',
        resolvedDriverId: null,
      }),
      'vehicle-1',
      state
    );

    expect(result.events).toHaveLength(0);
    expect((result.newState as DriverCalcState).activeDriverId).toBe('driver-a');
  });

  it('rehydrates persisted state from JSON', () => {
    const calculator = new DriverCalculator();
    const persisted = JSON.parse(
      JSON.stringify({
        activeDriverId: 'driver-a',
        activeDriverKey: 'KEY-A',
        since: '2024-01-01T00:00:00.000Z',
        lastTimestamp: '2024-01-01T00:00:00.000Z',
      })
    );

    const rehydrated = calculator.rehydrateState(persisted);
    expect(rehydrated.activeDriverId).toBe('driver-a');

    // A repeat of the same driver after rehydration emits no event.
    const result = calculator.process(
      makeMessage({
        timestamp: new Date('2024-01-01T00:05:00Z'),
        driverKey: 'KEY-A',
        resolvedDriverId: 'driver-a',
      }),
      'vehicle-1',
      rehydrated
    );
    expect(result.events).toHaveLength(0);
  });
});
