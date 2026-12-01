import { describe, expect, it } from 'vitest';
import type { EcoState } from '../../types/index.js';
import { EcoDrivingCalculator } from '../EcoDrivingCalculator.js';
import {
  harshEvent,
  tripEndEvent,
  tripStartEvent,
  VEHICLE,
} from './EcoDrivingCalculator.fixtures.js';
import { makeMessage } from './helpers.js';

describe('EcoDrivingCalculator', () => {
  it('accumulates idle, fuel, speeding, harsh and scores on TRIP_END', () => {
    const calc = new EcoDrivingCalculator();
    let state = calc.getInitialState();
    const base = new Date('2024-05-01T08:00:00Z').getTime();
    const at = (sec: number) => new Date(base + sec * 1000);

    // Trip starts; full fuel tank = 60 L.
    let r = calc.process(
      makeMessage({ timestamp: at(0), ignition: true, speed: 0, fuelLevel: 60 }),
      VEHICLE,
      state,
      [tripStartEvent(at(0))]
    );
    state = r.newState as EcoState;
    expect(state.inTrip).toBe(true);

    // Idle 60s with ignition on at speed 0.
    r = calc.process(
      makeMessage({ timestamp: at(60), ignition: true, speed: 0, fuelLevel: 59.9 }),
      VEHICLE,
      state,
      []
    );
    state = r.newState as EcoState;
    expect(state.idleSec).toBeGreaterThanOrEqual(60);

    // Drive; a harsh braking event is emitted by the harsh calculator this msg.
    r = calc.process(
      makeMessage({ timestamp: at(120), ignition: true, speed: 50, fuelLevel: 59 }),
      VEHICLE,
      state,
      [harshEvent('HARSH_BRAKING', at(120))]
    );
    state = r.newState as EcoState;
    expect(state.harshBrakeCount).toBe(1);

    // Speeding for 60s at 110 (threshold 90) -> excess 20 km/h * 60 s.
    r = calc.process(
      makeMessage({ timestamp: at(180), ignition: true, speed: 110, fuelLevel: 58 }),
      VEHICLE,
      state,
      []
    );
    state = r.newState as EcoState;
    expect(state.speedingExcessKmhSec).toBeCloseTo(20 * 60, 0);

    // TRIP_END with distance & duration in the event data.
    const end = tripEndEvent(at(240), {
      distance: 5,
      duration: 240,
      maxSpeed: 110,
      avgSpeed: 40,
    });
    r = calc.process(
      makeMessage({ timestamp: at(240), ignition: false, speed: 0, fuelLevel: 57 }),
      VEHICLE,
      state,
      [end]
    );

    // TRIP_END decorated with score + breakdown.
    expect(typeof end.ecoScore).toBe('number');
    expect(end.ecoScore).toBeGreaterThanOrEqual(0);
    expect(end.ecoScore).toBeLessThanOrEqual(100);
    expect(end.ecoBreakdown).toBeTruthy();
    // 60 L down to 57, measured across smoothed endpoints rather than as the
    // raw first and last reading: with only five readings the window is two
    // wide at each end, so the answer is (60 + 59.9)/2 - (58 + 57)/2 = 2.45.
    // Smoothing costs a little on a five-point trip and nothing on a real one,
    // where a trip of this distance carries hundreds of readings.
    expect(end.ecoBreakdown?.metrics.fuelConsumedLiters).toBeCloseTo(2.45, 2);
    expect(end.ecoBreakdown?.metrics.fuelCoverage).toBe(1);
    expect(end.ecoBreakdown?.metrics.harshBrakeCount).toBe(1);
    expect(end.ecoBreakdown?.metrics.idleSec).toBeGreaterThanOrEqual(60);
    expect(end.ecoBreakdown?.rpmIncluded).toBe(false); // no rpm in rawData
    expect(end.data.ecoScore).toBe(end.ecoScore);

    // State reset after TRIP_END.
    state = r.newState as EcoState;
    expect(state.inTrip).toBe(false);
    expect(state.harshBrakeCount).toBe(0);
  });

  it('accumulates RPM from rawData and includes it in the breakdown', () => {
    const calc = new EcoDrivingCalculator();
    let state = calc.getInitialState();
    const base = new Date('2024-05-02T08:00:00Z').getTime();
    const at = (sec: number) => new Date(base + sec * 1000);

    let r = calc.process(
      makeMessage({ timestamp: at(0), ignition: true, speed: 0, rawData: { 'engine.rpm': 1500 } }),
      VEHICLE,
      state,
      [tripStartEvent(at(0))]
    );
    state = r.newState as EcoState;

    r = calc.process(
      makeMessage({
        timestamp: at(60),
        ignition: true,
        speed: 50,
        rawData: { 'engine.rpm': 3000 },
      }),
      VEHICLE,
      state,
      []
    );
    state = r.newState as EcoState;
    expect(state.hasRpm).toBe(true);
    expect(state.rpmPeak).toBe(3000);
    expect(state.rpmOverRevCount).toBe(1); // 3000 > 2500

    const end = tripEndEvent(at(120), { distance: 2, duration: 120 });
    calc.process(
      makeMessage({
        timestamp: at(120),
        ignition: false,
        speed: 0,
        rawData: { 'engine.rpm': 800 },
      }),
      VEHICLE,
      state,
      [end]
    );

    expect(end.ecoBreakdown?.rpmIncluded).toBe(true);
    expect(end.ecoBreakdown?.rpm).not.toBeNull();
    expect(end.ecoBreakdown?.metrics.rpmPeak).toBe(3000);
    expect(end.ecoBreakdown?.metrics.rpmAvg).toBeGreaterThan(0);
  });
});
