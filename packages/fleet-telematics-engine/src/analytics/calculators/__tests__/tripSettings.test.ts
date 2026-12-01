import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../ingest/index.js';
import { DEFAULT_TRIP_PROFILE, type TripProfile } from '../../analysis-config/tripProfile.js';
import type { Event } from '../../types/index.js';
import { TripCalculator } from '../TripCalculator.js';
import { makeMessage } from './helpers.js';
import { runTrips } from './tripSeries.js';

/** The settings a unit can change about its trips (#115), each one doing what it says. */

const T0 = Date.UTC(2026, 9, 2, 8, 0, 0);

interface Step {
  /** Seconds since T0. */
  at: number;
  speed?: number | null;
  ignition?: boolean | null;
  /** Degrees north of the start; 0.01° is about 1.1 km. */
  north?: number;
}

function series(steps: Step[]): NormalizedMessage[] {
  return steps.map((s) =>
    makeMessage({
      timestamp: new Date(T0 + s.at * 1000),
      speed: s.speed === undefined ? 0 : s.speed,
      ignition: s.ignition === undefined ? true : s.ignition,
      lat: 59 + (s.north ?? 0),
      lon: 18,
    })
  );
}

/** Ten minutes at 60 km/h northwards, then fifteen parked with the ignition off. */
function journey(over: Partial<Step> = {}): Step[] {
  const steps: Step[] = [{ at: 0, speed: 0, ignition: false }];
  for (let i = 1; i <= 60; i++) steps.push({ at: i * 10, speed: 60, north: i * 0.0015, ...over });
  for (let i = 1; i <= 90; i++) {
    steps.push({ at: 600 + i * 10, speed: 0, ignition: false, north: 0.09, ...over });
  }
  return steps;
}

const ends = (events: Event[]) => events.filter((e) => e.type === 'TRIP_END');
const run = (steps: Step[], profile: Partial<TripProfile>, extra?: (i: number) => object) =>
  runTrips(
    new TripCalculator(),
    series(steps),
    { ...DEFAULT_TRIP_PROFILE, ...profile },
    extra as never
  );

describe('trip detection settings', () => {
  it('finds a trip by GPS alone when the tracker reports no speed', () => {
    const steps = journey({ speed: null, ignition: null });
    expect(ends(run(steps, { detection: ['speed'] }))).toHaveLength(0);
    const [trip] = ends(run(steps, { detection: ['gps'] }));
    expect(trip.data).toMatchObject({ distance: expect.closeTo(10, 0) });
  });

  it('finds a trip by ignition alone, ending when the ignition goes off', () => {
    const steps = journey({ speed: null });
    const [trip] = ends(run(steps, { detection: ['ignition'] }));
    expect(trip.data).toMatchObject({ endReason: 'ignition_off' });
  });

  it('splits a trip at a silence longer than the maximum gap', () => {
    const steps = journey();
    // Twenty minutes with no messages in the middle of the drive.
    const shifted = steps.map((s) => (s.at > 300 ? { ...s, at: s.at + 1200 } : s));
    expect(ends(run(shifted, {}))).toHaveLength(1);
    const split = ends(run(shifted, { maxGapMs: 15 * 60_000 }));
    expect(split.map((e) => e.data?.endReason)).toEqual(['gps_gap', 'ignition_off']);
  });

  it('drops a fix no vehicle could reach from the distance', () => {
    const steps = journey();
    // Three kilometres north and back in ten seconds each way: under the
    // plausibility cap distance has always had, so only the filter catches it.
    steps[30] = { ...steps[30], north: steps[30].north! + 0.03 };
    const kept = ends(run(steps, {}))[0].data?.distance as number;
    const filtered = ends(run(steps, { maxValidSpeedKmh: 200 }))[0].data?.distance as number;
    expect(kept).toBeGreaterThan(filtered);
    expect(filtered).toBeCloseTo(9.9, 0);
  });

  it('marks a trip private when the private-use sensor read on for most of it', () => {
    const steps = journey();
    const on = run(steps, {}, () => ({ tripPrivateUse: true }));
    const off = run(steps, {}, (i) => ({ tripPrivateUse: i < 10 }));
    const none = run(steps, {});
    expect(ends(on)[0].data?.privateUse).toBe(true);
    expect(ends(off)[0].data?.privateUse).toBe(false);
    expect(ends(none)[0].data).not.toHaveProperty('privateUse');
  });

  it('never writes the private-use reading into the state Redis keeps', () => {
    const calculator = new TripCalculator();
    const state = { ...calculator.getInitialState(), tripPrivateUse: true };
    const result = calculator.process(
      makeMessage({ ignition: true, speed: 0 }),
      'vehicle-1',
      state
    );
    expect(result.newState).not.toHaveProperty('tripPrivateUse');
  });
});
