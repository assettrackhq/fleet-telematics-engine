import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../../ingest/index.js';
import { hasOpen, partitionsFor, prune, UNPARTITIONED } from '../partitions.js';
import type { GeofenceShape } from '../selectors.js';

/**
 * Which parallel intervals a message is evaluated against.
 *
 * The failure this prevents is silent in both directions: too few partitions
 * and a visit never closes, too many and a fleet's state document grows a key
 * per geofence per vehicle for ever.
 */

const DEPOT: GeofenceShape = {
  id: 'depot',
  organizationId: 'org',
  type: 'CIRCLE',
  geometry: null,
  centerLat: 59.33,
  centerLon: 18.06,
  radius: 500,
} as GeofenceShape;

const YARD: GeofenceShape = {
  id: 'yard',
  organizationId: 'org',
  type: 'CIRCLE',
  centerLat: 59.4,
  centerLon: 18.06,
  geometry: null,
  radius: 500,
} as GeofenceShape;

function message(lat: number, lon = 18.06): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date('2026-08-29T10:00:00Z'),
    lat,
    lon,
    altitude: 0,
    speed: 10,
    course: 0,
    satellites: 8,
    hdop: 1,
    positionValid: true,
    ignition: true,
    movement: null,
    gsmSignal: 20,
    batteryVoltage: 4,
    externalVoltage: 13,
    fuelLevel: 50,
    mileage: null,
    rawData: { trailer: 'TR-7' },
  };
}

const context = (lat: number) => ({ message: message(lat), geofences: [DEPOT, YARD] });

describe('geofence partitions', () => {
  it('is one key for a calculator that has no partition', () => {
    expect(partitionsFor(null, {}, context(59.33))).toEqual([UNPARTITIONED]);
  });

  it('names the geofences the vehicle is inside', () => {
    expect(partitionsFor({ type: 'geofence' }, {}, context(59.33))).toEqual(['depot']);
  });

  it('keeps evaluating a partition the vehicle has left but not closed', () => {
    // The whole reason the open ones are included. A visit closes by being
    // evaluated and found inactive — a vehicle that drove out and is never
    // evaluated against that depot again leaves the interval open for ever and
    // the row is never written.
    const open = { depot: { openedAt: '2026-08-29T09:00:00Z' } };

    expect(partitionsFor({ type: 'geofence' }, open, context(59.4)).sort()).toEqual([
      'depot',
      'yard',
    ]);
  });

  it('treats a missing fix as no partitions rather than as outside', () => {
    // Guessing would close every visit whenever the sky is obstructed and open
    // a fresh one when it clears.
    const blind = { ...context(59.33), message: { ...message(59.33), lat: null, lon: null } };

    expect(partitionsFor({ type: 'geofence' }, {}, blind)).toEqual([]);
  });
});

describe('sensor partitions', () => {
  it('splits on the sensor value', () => {
    expect(partitionsFor({ type: 'sensor', sensor: 'trailer' }, {}, context(59.33))).toEqual([
      'TR-7',
    ]);
  });

  it('says nothing when the sensor drops out mid-journey', () => {
    // Not a partition called null: the interval already open under `TR-7`
    // should be left alone rather than joined by a second one.
    const dropped = { ...context(59.33), message: { ...message(59.33), rawData: {} } };

    expect(partitionsFor({ type: 'sensor', sensor: 'trailer' }, {}, dropped)).toEqual([]);
  });
});

describe('housekeeping', () => {
  it('reports the slug open while any partition is', () => {
    expect(hasOpen({ a: {}, b: { openedAt: '2026-08-29T09:00:00Z' } })).toBe(true);
    expect(hasOpen({ a: {}, b: {} })).toBe(false);
    expect(hasOpen(undefined)).toBe(false);
  });

  it('drops partitions with nothing left to remember', () => {
    // A fleet with a thousand geofences would otherwise carry a key per
    // geofence per vehicle in a document read and written on every webhook.
    const pruned = prune({
      spent: {},
      pending: { pendingSince: '2026-08-29T09:00:00Z' },
      open: { openedAt: '2026-08-29T09:00:00Z' },
    });

    expect(Object.keys(pruned).sort()).toEqual(['open', 'pending']);
  });
});
