import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../../ingest/index.js';
import type { EngineContext } from '../../../context.js';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { IntervalEngine } from '../IntervalEngine.js';
import type { GeofenceShape } from '../selectors.js';
import { ZONE_MEMORY_KEY, type ZoneMemory, ZoneTracker } from '../zoneTracking.js';
import { fakeJobContext } from './fakeContext.js';
import { message } from './runner.fixtures.js';

/**
 * Which geofences a vehicle is in, message by message. Each case is a visit
 * or an alert a raw point-in-shape test gets wrong: a unit parked on the fence
 * flickering out and in, a fix without satellites moving it out, a short
 * zone driven through between two reports, a corridor across 180°.
 */

// At latitude 59.33 a metre is 1/111195 of a degree north.
const north = (m: number) => m / 111195;

const DEPOT: GeofenceShape = {
  id: 'depot',
  type: 'CIRCLE',
  geometry: null,
  centerLat: 59.33,
  centerLon: 18.06,
  radius: 100,
};

/** A 40 m wide gate 1 km north of the depot, across the road the tests drive. */
const GATE: GeofenceShape = {
  id: 'gate',
  type: 'POLYGON',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [18.05, 59.33 + north(1000)],
        [18.07, 59.33 + north(1000)],
        [18.07, 59.33 + north(1040)],
        [18.05, 59.33 + north(1040)],
        [18.05, 59.33 + north(1000)],
      ],
    ],
  },
  centerLat: null,
  centerLon: null,
  radius: null,
};

const at = (s: number) => new Date(Date.UTC(2026, 7, 29, 10, 0, s)).toISOString();
const fix = (s: number, metresNorth: number, extra: Partial<NormalizedMessage> = {}) =>
  message(at(s), { lat: 59.33 + north(metresNorth), ...extra });

function walk(geofences: GeofenceShape[], messages: NormalizedMessage[], memory?: ZoneMemory) {
  const tracker = new ZoneTracker(geofences, memory);
  return messages.map((m) => tracker.step(m));
}

describe('ZoneTracker', () => {
  it('keeps a unit parked on the fence inside while its fix wanders across it', () => {
    expect(walk([DEPOT], [fix(0, 0), fix(30, 110), fix(60, 95), fix(90, 120)])).toEqual([
      ['depot'],
      ['depot'],
      ['depot'],
      ['depot'],
    ]);
  });

  it('lets it out once it is past the band', () => {
    expect(walk([DEPOT], [fix(0, 0), fix(30, 130)])).toEqual([['depot'], []]);
  });

  it('does not take a unit in on the band alone', () => {
    expect(walk([DEPOT], [fix(0, 300), fix(30, 110)])).toEqual([[], []]);
  });

  it('holds the last good answer through a fix the tracker does not vouch for', () => {
    const steps = walk(
      [DEPOT],
      [
        fix(0, 0),
        fix(30, 5000, { positionValid: false }),
        fix(60, 5000, { satellites: 2 }),
        fix(90, 5000, { hdop: 12 }),
        fix(120, 5000),
      ]
    );
    expect(steps).toEqual([['depot'], ['depot'], ['depot'], ['depot'], []]);
  });

  it('does not take a unit in on a bad fix either', () => {
    expect(walk([DEPOT], [fix(0, 3000), fix(30, 0, { satellites: 0 })])).toEqual([[], []]);
  });

  it('counts a zone driven through between two reports, for that report only', () => {
    // 900 m to 1100 m in 10 s: neither fix is in the 40 m gate.
    expect(walk([GATE], [fix(0, 900), fix(10, 1100), fix(20, 1300)])).toEqual([[], ['gate'], []]);
  });

  it('does not draw a line across a long silence', () => {
    expect(walk([GATE], [fix(0, 900), fix(600, 1100)])).toEqual([[], []]);
  });

  it('does not draw a line back to a fix it refused', () => {
    expect(walk([GATE], [fix(0, 900), fix(5, 1100, { satellites: 1 }), fix(10, 900)])).toEqual([
      [],
      [],
      [],
    ]);
  });

  it('places a late message without moving the memory back', () => {
    const tracker = new ZoneTracker([DEPOT], undefined);
    tracker.step(fix(60, 0));
    expect(tracker.step(fix(30, 3000))).toEqual([]);
    expect(tracker.step(fix(90, 110))).toEqual(['depot']);
  });

  it('crosses a corridor that spans 180°, and not one on the far side of the earth', () => {
    const corridor: GeofenceShape = {
      id: 'strait',
      type: 'LINE',
      geometry: {
        type: 'LineString',
        coordinates: [
          [179.9, 10],
          [-179.9, 10],
        ],
      },
      centerLat: null,
      centerLon: null,
      radius: 100,
    };
    const there = (s: number, lat: number, lon: number) => message(at(s), { lat, lon });
    expect(
      walk([corridor], [there(0, 10.005, 180), there(10, 9.995, -179.995), there(20, 10, 0)])
    ).toEqual([[], ['strait'], []]);
  });

  it('forgets a geofence the fleet no longer has', () => {
    expect(walk([], [fix(0, 0)], { inside: ['depot'] })).toEqual([[]]);
    expect(walk([GATE], [fix(0, 0, { satellites: 0 })], { inside: ['depot'] })).toEqual([[]]);
  });
});

describe('ZoneTracker through the engine', () => {
  it('remembers the last fix between batches, so a crossing spans two webhooks', async () => {
    const { ctx, store } = fakeJobContext({
      profiles: async (_kind, ids) => {
        const config = {
          'gate-crossed': {
            ...BUILTIN_CALCULATORS['geofence-visit'],
            slug: 'gate-crossed',
            behavior: {
              ...BUILTIN_CALCULATORS['geofence-visit'].behavior,
              minActiveS: 0,
              minDurationS: 0,
            },
            notifications: { onStart: {}, onEnd: {} },
          },
        };
        return new Map(ids.map((id) => [id, { config, maxVersion: 1 }])) as never;
      },
      geofences: async () => new Map([['o1', [GATE]]]) as never,
    });
    const engine = (m: NormalizedMessage) =>
      new IntervalEngine(ctx as EngineContext).process([
        { vehicleId: 'v1', organizationId: 'o1', messages: [m] },
      ]);

    await engine(fix(0, 900));
    expect(JSON.parse(store.get(`${ZONE_MEMORY_KEY}:v1`) ?? '{}')).toMatchObject({
      last: { lat: 59.33 + north(900) },
      inside: [],
    });
    const { transitions } = await engine(fix(10, 1100));
    expect(transitions.map((t) => t.type)).toEqual(['gate-crossed:start']);
  });
});
