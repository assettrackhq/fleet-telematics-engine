import { describe, expect, it } from 'vitest';
import { haversineDistance, isPointInCircle, isPointInPolygon, toRad } from '../geometry.js';

describe('haversineDistance', () => {
  it('measures a known route', () => {
    // Warsaw → Kraków, ~252 km by great circle.
    const metres = haversineDistance(52.2297, 21.0122, 50.0647, 19.945);
    expect(metres).toBeCloseTo(251976.6, 0);
  });

  it('measures one degree of latitude as ~111 km anywhere', () => {
    expect(haversineDistance(0, 0, 1, 0)).toBeCloseTo(111194.9, 0);
    expect(haversineDistance(52, 21, 53, 21)).toBeCloseTo(111194.9, 0);
  });

  it('is zero for a vehicle that has not moved, and symmetric otherwise', () => {
    expect(haversineDistance(52.2297, 21.0122, 52.2297, 21.0122)).toBe(0);
    expect(haversineDistance(52.2297, 21.0122, 50.0647, 19.945)).toBeCloseTo(
      haversineDistance(50.0647, 19.945, 52.2297, 21.0122),
      6
    );
  });

  it('shortens a degree of longitude as latitude rises', () => {
    expect(haversineDistance(60, 20, 60, 21)).toBeLessThan(haversineDistance(0, 20, 0, 21));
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

  it('accepts the centre and rejects a point beyond the radius', () => {
    expect(isPointInCircle(52, 21, 52, 21, 100)).toBe(true);
    expect(isPointInCircle(52.2297, 21.0122, 50.0647, 19.945, 100_000)).toBe(false);
  });
});

describe('toRad', () => {
  it('converts the angles the formula is built on', () => {
    expect(toRad(0)).toBe(0);
    expect(toRad(180)).toBeCloseTo(Math.PI, 12);
    expect(toRad(-90)).toBeCloseTo(-Math.PI / 2, 12);
  });
});
