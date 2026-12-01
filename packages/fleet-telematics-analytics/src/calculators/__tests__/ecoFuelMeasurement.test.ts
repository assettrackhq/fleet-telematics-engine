import { describe, expect, it } from 'vitest';
import type { EcoState, Event } from '../../types/index.js';
import { EcoDrivingCalculator } from '../EcoDrivingCalculator.js';
import { NEUTRAL_FUEL_SCORE } from '../eco/FuelEfficiencyEngine.js';
import { makeMessage } from './helpers.js';

/**
 * Fuel carries 42% of the eco-score when there is no RPM telemetry, and it used
 * to be measured by summing every downward tick of the level. A float sensor
 * dips and recovers constantly; summing only the dips never cancels them, so
 * the total grew with the length of the trip rather than with the fuel burnt.
 *
 * Replaying recorded telemetry, a 39 km run measured 14.3 L that way
 * against 7 L net — roughly double, and doubling is enough to clear the
 * 25 L/100km that scores zero. Every one of the twelve longest trips in that
 * sample scored zero on fuel, which capped a flawless trip at 57.89 out of 100.
 * Green begins at 60, so no trip over 500 m could be anything but Red, while a
 * vehicle shuffling around a yard stayed under the distance floor and scored
 * neutral. The score rewarded not driving.
 */

const VEHICLE = 'vehicle-fuel-1';
const BASE = new Date('2026-08-25T06:00:00Z').getTime();
const at = (sec: number) => new Date(BASE + sec * 1000);

function tripStart(ts: Date): Event {
  return { vehicleId: VEHICLE, type: 'TRIP_START', timestamp: ts, data: {} };
}

function tripEnd(ts: Date, distanceKm: number, durationSec: number): Event {
  return {
    vehicleId: VEHICLE,
    type: 'TRIP_END',
    timestamp: ts,
    data: { distance: distanceKm, duration: durationSec },
  };
}

/**
 * Drive a trip whose fuel readings are given in order, one every ten seconds.
 * A null stands for a message the sensor did not answer, which can be most of
 * them. Returns the decorated TRIP_END.
 */
function runTrip(levels: Array<number | null>, distanceKm = 40): Event {
  const calc = new EcoDrivingCalculator();
  let state: EcoState = calc.getInitialState();

  levels.forEach((level, i) => {
    const message = makeMessage({
      timestamp: at(i * 10),
      ignition: true,
      speed: 50,
      fuelLevel: level,
    });
    const prior = i === 0 ? [tripStart(at(0))] : [];
    state = calc.process(message, VEHICLE, state, prior).newState as EcoState;
  });

  const end = tripEnd(at(levels.length * 10), distanceKm, levels.length * 10);
  calc.process(
    makeMessage({
      timestamp: end.timestamp,
      ignition: false,
      speed: 0,
      fuelLevel: levels[levels.length - 1],
    }),
    VEHICLE,
    state,
    [end]
  );
  return end;
}

/** A level that dips and recovers around `centre`, netting to nothing. */
function jitter(centre: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => centre + [0, -2, 1, -1, 2][i % 5]);
}

describe('fuel burnt over a trip', () => {
  it('is not the sum of every dip the sensor takes', () => {
    // Forty readings drifting down from 300 to 295 with the sensor wobbling
    // +/-2 L on top. Five litres went. Summing the downward steps counts the
    // wobble forty times over and answers somewhere near sixty.
    const levels = jitter(300, 40).map((v, i) => v - i * 0.128);
    const end = runTrip(levels);
    const consumed = end.ecoBreakdown?.metrics.fuelConsumedLiters as number;
    expect(consumed).toBeGreaterThan(0);
    expect(consumed).toBeLessThan(10);
  });

  it('is what the tank lost from one end of the trip to the other', () => {
    // 300 L down to 281 across twenty readings, with the usual wobble on top.
    const levels = Array.from({ length: 20 }, (_, i) => 300 - i + [0, -1, 1][i % 3]);
    const end = runTrip(levels);
    expect(end.ecoBreakdown?.metrics.fuelConsumedLiters).toBeCloseTo(19, 0);
  });

  it('adds back fuel put in on the way', () => {
    // Burns 10 L, takes on 100, burns 10 more: 20 L consumed, not a negative.
    const levels = [...Array.from({ length: 10 }, (_, i) => 200 - i)];
    levels.push(...Array.from({ length: 10 }, (_, i) => 291 - i));
    const end = runTrip(levels);
    const consumed = end.ecoBreakdown?.metrics.fuelConsumedLiters;
    expect(consumed).not.toBeNull();
    expect(consumed as number).toBeGreaterThan(15);
    expect(consumed as number).toBeLessThan(25);
  });
});

describe('when the measurement cannot be trusted', () => {
  it('says so rather than scoring the driver zero', () => {
    // 250 L claimed over 40 km. The sensor is broken, the driver is not.
    const levels = Array.from({ length: 20 }, (_, i) => 400 - i * 13);
    const end = runTrip(levels);
    expect(end.ecoBreakdown?.fuel.score).toBe(NEUTRAL_FUEL_SCORE);
    expect(end.ecoBreakdown?.fuel.score).not.toBe(0);
  });

  it('does not hand out a perfect score for a tank that never moved', () => {
    // A sensor stuck at one value would otherwise read as flawless economy.
    const end = runTrip(Array.from({ length: 20 }, () => 300));
    expect(end.ecoBreakdown?.fuel.score).toBe(NEUTRAL_FUEL_SCORE);
  });

  it('will not score a trip the sensor mostly sat out', () => {
    // Three readings across a forty-kilometre run measure nothing. On this
    // fleet the sensor answers about a third of the time, and trip coverage
    // came out either near 100% or under 20% — nothing in between.
    const levels: Array<number | null> = Array.from({ length: 20 }, () => null);
    levels[0] = 300;
    levels[9] = 260;
    levels[19] = 220;
    const end = runTrip(levels);
    expect(end.ecoBreakdown?.metrics.fuelConsumedLiters).toBeNull();
    expect(end.ecoBreakdown?.metrics.fuelCoverage).toBeCloseTo(0.19, 2);
    expect(end.ecoBreakdown?.fuel.score).toBe(NEUTRAL_FUEL_SCORE);
  });

  it('reports coverage so a neutral score can be explained', () => {
    const end = runTrip(jitter(300, 20));
    expect(end.ecoBreakdown?.metrics.fuelCoverage).toBe(1);
  });

  it('does not let one spike at the start set the baseline', () => {
    // A single reading of 480 on a tank sitting at 300. Taken literally it
    // would report 180 L burnt before the vehicle had gone anywhere.
    const levels = [480, ...Array.from({ length: 19 }, (_, i) => 300 - i * 0.5)];
    const end = runTrip(levels);
    expect(end.ecoBreakdown?.metrics.fuelConsumedLiters as number).toBeLessThan(30);
  });
});
