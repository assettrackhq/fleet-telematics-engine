import { describe, expect, it } from 'vitest';
import {
  haversineDistance,
  isPointInCircle,
  isPointInGeofence,
  isPointInPolygon,
} from '../geometry.js';

describe('haversineDistance', () => {
  it('measures a known route', () => {
    // Warsaw → Kraków, ~252 km by great circle.
    const metres = haversineDistance(52.2297, 21.0122, 50.0647, 19.945);
    expect(metres).toBeCloseTo(251976.6, 0);
  });
});

describe('isPointInPolygon', () => {
  // A rectangle over Warsaw in GeoJSON order — [lon, lat], NOT [lat, lon].
  const rect: [number, number][] = [
    [20, 52],
    [22, 52],
    [22, 53],
    [20, 53],
    [20, 52],
  ];

  it('accepts a point inside and rejects points outside on either axis', () => {
    expect(isPointInPolygon(52.5, 21, rect)).toBe(true);
    expect(isPointInPolygon(52.5, 25, rect)).toBe(false);
    expect(isPointInPolygon(51, 21, rect)).toBe(false);
  });

  it('reads the polygon as [lon, lat]', () => {
    // The same point with its arguments swapped must NOT match: a rectangle
    // this thin in one axis is how a lat/lon mix-up shows up as a miss rather
    // than as a geofence that fires everywhere.
    expect(isPointInPolygon(21, 52.5, rect)).toBe(false);
  });

  it('counts the south and west edges as inside', () => {
    // Ray casting is half-open: whichever edges it includes, a vehicle parked on
    // a boundary must answer the same way twice, or it alternates enter/exit.
    expect(isPointInPolygon(52, 21, rect)).toBe(true);
    expect(isPointInPolygon(52.5, 20, rect)).toBe(true);
    expect(isPointInPolygon(52, 20, rect)).toBe(true);
  });

  it('handles a concave polygon', () => {
    // An L: the notch in the top-right corner is outside.
    const shape: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
      [0, 0],
    ];
    expect(isPointInPolygon(1, 1, shape)).toBe(true);
    expect(isPointInPolygon(3, 3, shape)).toBe(false);
  });
});

describe('isPointInCircle', () => {
  it('includes the radius itself', () => {
    const radius = haversineDistance(52, 21, 52.01, 21);
    expect(isPointInCircle(52.01, 21, 52, 21, radius)).toBe(true);
    expect(isPointInCircle(52.01, 21, 52, 21, radius - 1)).toBe(false);
  });
});

describe('isPointInGeofence with holes and parts', () => {
  const square = (x: number, y: number, size: number): [number, number][] => [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
    [x, y],
  ];
  const shape = (geometry: unknown) => ({
    type: 'POLYGON',
    geometry,
    centerLat: null,
    centerLon: null,
    radius: null,
  });

  it('leaves out a hole in a polygon', () => {
    const yard = shape({ type: 'Polygon', coordinates: [square(0, 0, 10), square(4, 4, 2)] });
    expect(isPointInGeofence(1, 1, yard)).toBe(true);
    expect(isPointInGeofence(5, 5, yard)).toBe(false);
  });

  it('counts a point in any part of a multi-polygon, but not in the hole of a part', () => {
    const sites = shape({
      type: 'MultiPolygon',
      coordinates: [[square(0, 0, 2)], [square(10, 10, 4), square(11, 11, 1)]],
    });
    expect(isPointInGeofence(1, 1, sites)).toBe(true);
    expect(isPointInGeofence(13, 13, sites)).toBe(true);
    expect(isPointInGeofence(11.5, 11.5, sites)).toBe(false);
    expect(isPointInGeofence(5, 5, sites)).toBe(false);
  });
});
