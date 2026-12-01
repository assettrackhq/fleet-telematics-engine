import { describe, expect, it } from 'vitest';
import type { EcoState } from '../../types/index.js';
import { EcoDrivingCalculator } from '../EcoDrivingCalculator.js';
import { tripEndEvent, tripStartEvent, VEHICLE } from './EcoDrivingCalculator.fixtures.js';
import { makeMessage } from './helpers.js';

describe('EcoDrivingCalculator', () => {
  it('still scores a TRIP_END even with no accumulated state (cold start)', () => {
    const calc = new EcoDrivingCalculator();
    const state = calc.getInitialState();
    const ts = new Date('2024-05-03T08:00:00Z');
    const end = tripEndEvent(ts, { distance: 10, duration: 600 });

    const r = calc.process(
      makeMessage({ timestamp: ts, ignition: false, speed: 0, fuelLevel: null }),
      VEHICLE,
      state,
      [end]
    );

    expect(typeof end.ecoScore).toBe('number');
    expect(end.ecoBreakdown?.metrics.fuelConsumedLiters).toBeNull();
    expect((r.newState as EcoState).inTrip).toBe(false);
  });

  it('uses the injected per-vehicle speedLimit (not the default 90) for speeding excess', () => {
    const calc = new EcoDrivingCalculator();
    const base = new Date('2024-05-05T08:00:00Z').getTime();
    const at = (sec: number) => new Date(base + sec * 1000);

    // Inject a per-vehicle limit of 60 km/h (Vehicle.speedLimit) into the state.
    let state = { ...calc.getInitialState(), configSpeedLimit: 60 } as EcoState;

    let r = calc.process(
      makeMessage({ timestamp: at(0), ignition: true, speed: 0 }),
      VEHICLE,
      state,
      [tripStartEvent(at(0))]
    );
    state = r.newState as EcoState;
    // Injected config survives the TRIP_START reset.
    expect(state.configSpeedLimit).toBe(60);

    // Drive at 80 km/h for 60s. Over the injected 60 limit by 20 (NOT under the
    // default 90, which would record zero excess).
    r = calc.process(
      makeMessage({ timestamp: at(60), ignition: true, speed: 80 }),
      VEHICLE,
      state,
      []
    );
    state = r.newState as EcoState;
    expect(state.speedingExcessKmhSec).toBeCloseTo(20 * 60, 0);
  });

  it('falls back to the default threshold (90) when no speedLimit is injected', () => {
    const calc = new EcoDrivingCalculator();
    let state = calc.getInitialState() as EcoState;
    const base = new Date('2024-05-06T08:00:00Z').getTime();
    const at = (sec: number) => new Date(base + sec * 1000);

    let r = calc.process(
      makeMessage({ timestamp: at(0), ignition: true, speed: 0 }),
      VEHICLE,
      state,
      [tripStartEvent(at(0))]
    );
    state = r.newState as EcoState;

    // 80 km/h is UNDER the default 90 -> no excess accrued.
    r = calc.process(
      makeMessage({ timestamp: at(60), ignition: true, speed: 80 }),
      VEHICLE,
      state,
      []
    );
    state = r.newState as EcoState;
    expect(state.speedingExcessKmhSec).toBe(0);
  });

  it('ignores out-of-order messages', () => {
    const calc = new EcoDrivingCalculator();
    let state = calc.getInitialState();
    const base = new Date('2024-05-04T08:00:00Z').getTime();

    let r = calc.process(
      makeMessage({ timestamp: new Date(base + 60_000), ignition: true, speed: 10 }),
      VEHICLE,
      state,
      [tripStartEvent(new Date(base + 60_000))]
    );
    state = r.newState as EcoState;
    const idleBefore = state.idleSec;

    // Older message -> ignored.
    r = calc.process(
      makeMessage({ timestamp: new Date(base), ignition: true, speed: 0 }),
      VEHICLE,
      state,
      []
    );
    expect((r.newState as EcoState).idleSec).toBe(idleBefore);
  });
});
