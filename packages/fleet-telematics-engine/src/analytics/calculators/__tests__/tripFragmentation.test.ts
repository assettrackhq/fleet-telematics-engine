import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../ingest/index.js';
import { TripCalculator } from '../trip/index.js';

/**
 * Of 218 recorded trips, 129 (59%) were shorter than the
 * configured 0.3 km minimum, and idle_timeout was the leading end reason: a
 * single city journey was being chopped into fragments, and parked vehicles
 * were producing 0.0 km "trips".
 *
 * Two causes: the movement threshold called a truck crawling at 4 km/h idle,
 * and the start gate accepted one GPS blip above 3 km/h as a trip.
 */
const STEP_S = 10; // trackers report far more often than once a minute

function msg(step: number, speed: number): NormalizedMessage {
  return {
    ident: 'test-device',
    timestamp: new Date(Date.UTC(2026, 7, 13, 8, 0, step * STEP_S)),
    lat: -6.85,
    lon: 39.29,
    speed,
    ignition: true,
    course: 90,
  } as unknown as NormalizedMessage;
}

/** Feed a speed profile through the calculator and collect the events. */
function run(profile: number[]) {
  const calc = new TripCalculator();
  let state = calc.getInitialState() as Record<string, unknown>;
  const types: string[] = [];
  profile.forEach((speed, i) => {
    const res = calc.process(msg(i, speed), 'veh-1', state);
    state = res.newState;
    for (const e of res.events) types.push(e.type);
  });
  return types;
}

describe('trip fragmentation', () => {
  it('does not open a trip for a parked vehicle that blips once', () => {
    // One sample at 4 km/h, then stationary — previously enough to start a trip.
    const types = run([0, 4, ...Array(30).fill(0)]);
    expect(types).not.toContain('TRIP_START');
    expect(types).not.toContain('TRIP_END');
  });

  it('opens a trip once the vehicle actually keeps moving', () => {
    const types = run([0, ...Array(14).fill(12)]);
    expect(types).toContain('TRIP_START');
  });

  it('keeps one trip through a crawl that used to read as idle', () => {
    // Six minutes crawling at 4 km/h: under the old 5 km/h threshold this was
    // "idle" and the 5-minute timeout closed the trip mid-journey.
    const types = run([0, ...Array(12).fill(12), ...Array(36).fill(4), ...Array(12).fill(12)]);
    expect(types.filter((t) => t === 'TRIP_START')).toHaveLength(1);
    expect(types).not.toContain('TRIP_END');
  });

  it('still ends the trip on a genuinely long stop', () => {
    const types = run([0, ...Array(14).fill(12), ...Array(80).fill(0)]);
    expect(types).toContain('TRIP_START');
    expect(types).toContain('TRIP_END');
  });

  // --- Ignition-flag flicker ---------------------------------------------
  //
  // One vehicle drove continuously for three and three quarter hours —
  // 21.5 km — and was recorded as five
  // separate trips, split by gaps of four, seven, twelve and thirteen seconds.
  // A single `ignition = 0` sample closed the trip and the next moving sample
  // opened another. At one of those splits the vehicle was doing 11 km/h with
  // 28 V on the bus, which is an alternator charging, not a parked truck.

  /** Same as `run`, but each step carries its own ignition value. */
  function runWithIgnition(profile: Array<[number, boolean]>) {
    const calc = new TripCalculator();
    let state = calc.getInitialState() as Record<string, unknown>;
    const types: string[] = [];
    profile.forEach(([speed, ignition], i) => {
      const message = { ...msg(i, speed), ignition } as NormalizedMessage;
      const res = calc.process(message, 'veh-1', state);
      state = res.newState;
      for (const e of res.events) types.push(e.type);
    });
    return types;
  }

  const moving = (steps: number): Array<[number, boolean]> =>
    Array(steps).fill([12, true] as [number, boolean]);

  it('records one trip when the ignition flag drops while the vehicle moves', () => {
    const types = runWithIgnition([
      [0, true],
      ...moving(14),
      [11, false],
      [8, false],
      ...moving(14),
    ]);
    expect(types.filter((t) => t === 'TRIP_START')).toHaveLength(1);
    expect(types).not.toContain('TRIP_END');
  });

  it('does not close a trip on a momentary ignition drop at a standstill', () => {
    // Stationary for two samples with the flag off — twenty seconds, far short
    // of the grace period — then moving again.
    const types = runWithIgnition([
      [0, true],
      ...moving(14),
      [0, false],
      [0, false],
      ...moving(14),
    ]);
    expect(types).not.toContain('TRIP_END');
  });

  it('closes the trip once the ignition has stayed off for the grace period', () => {
    const types = runWithIgnition([[0, true], ...moving(14), ...Array(10).fill([0, false])]);
    expect(types).toContain('TRIP_START');
    expect(types).toContain('TRIP_END');
  });
});
