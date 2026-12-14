import { describe, expect, it } from 'vitest';
import { isGeofenceActiveNow } from '../calculators/geofenceZone.js';
import type { GeofenceData } from '../geofences.js';

/** A zone's days and hours are the ones its operator wrote, read in its own zone. */

const zone = (schedule: Partial<GeofenceData>): GeofenceData => ({
  id: 'gf_1',
  name: 'Depot',
  type: 'CIRCLE',
  geometry: null,
  centerLat: 59.3,
  centerLon: 18.1,
  radius: 100,
  category: 'depot',
  speedLimit: null,
  alertOnEnter: true,
  alertOnExit: true,
  alertMinDwell: null,
  alertMaxDwell: null,
  activeStartTime: null,
  activeEndTime: null,
  activeDays: [0, 1, 2, 3, 4, 5, 6],
  applyToAll: true,
  ...schedule,
});

const at = (iso: string) => new Date(iso);

describe('isGeofenceActiveNow', () => {
  const office = zone({
    timeZone: 'Europe/Stockholm',
    activeStartTime: '08:00',
    activeEndTime: '17:00',
    activeDays: [1, 2, 3, 4, 5],
  });

  it('reads the hours in the zone, across a DST change', () => {
    // Friday 27 March 2026 is CET (+1), Monday 30 March is CEST (+2).
    expect(isGeofenceActiveNow(office, at('2026-03-27T07:30:00Z'))).toBe(true);
    expect(isGeofenceActiveNow(office, at('2026-03-27T06:30:00Z'))).toBe(false);
    expect(isGeofenceActiveNow(office, at('2026-03-30T06:30:00Z'))).toBe(true);
    expect(isGeofenceActiveNow(office, at('2026-03-30T15:30:00Z'))).toBe(false);
  });

  it('reads the weekday in the zone, Sunday as 0', () => {
    const sunday = zone({ timeZone: 'Europe/Stockholm', activeDays: [0] });
    // Saturday 23:30 in UTC is Sunday 00:30 in Stockholm.
    expect(isGeofenceActiveNow(sunday, at('2026-03-28T23:30:00Z'))).toBe(true);
    expect(isGeofenceActiveNow(sunday, at('2026-03-28T21:30:00Z'))).toBe(false);
  });

  it('keeps a window past midnight, both ends inside it', () => {
    const night = zone({ activeStartTime: '22:00', activeEndTime: '06:00' });
    expect(isGeofenceActiveNow(night, at('2026-06-01T06:00:00Z'))).toBe(true);
    expect(isGeofenceActiveNow(night, at('2026-06-01T06:01:00Z'))).toBe(false);
    expect(isGeofenceActiveNow(night, at('2026-06-01T22:00:00Z'))).toBe(true);
  });

  it('is watched at no time it cannot read', () => {
    expect(isGeofenceActiveNow(zone({}), new Date('not a time'))).toBe(false);
  });
});
