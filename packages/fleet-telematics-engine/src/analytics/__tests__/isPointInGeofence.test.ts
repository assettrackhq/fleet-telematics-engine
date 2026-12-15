import { describe, expect, it } from 'vitest';
import {
  distanceToLine,
  haversineDistance,
  isPointInGeofence,
  isPointNearGeofence,
} from '../geometry.js';

const polygon = {
  type: 'POLYGON',
  geometry: {
    type: 'Polygon',
    // GeoJSON order: [lon, lat]
    coordinates: [
      [
        [10, 50],
        [11, 50],
        [11, 51],
        [10, 51],
        [10, 50],
      ],
    ],
  },
  centerLat: null,
  centerLon: null,
  radius: null,
};
const circle = { type: 'CIRCLE', geometry: null, centerLat: 50, centerLon: 10, radius: 1000 };

// At latitude 50 a metre is 1/111195 of a degree north and 1/71474 of a degree east.
const north = (m: number) => m / 111195;
const east = (m: number) => m / 71474;
const line = (coordinates: [number, number][], radius: number | null = 50) => ({
  type: 'LINE',
  geometry: { type: 'LineString', coordinates },
  centerLat: null,
  centerLon: null,
  radius,
});
const road = line([
  [10, 50],
  [10.01, 50],
]);

describe('isPointInGeofence', () => {
  it('a circle holds the points within its radius', () => {
    expect(isPointInGeofence(50.001, 10, circle)).toBe(true);
    expect(isPointInGeofence(50.1, 10, circle)).toBe(false);
  });

  it('a shape missing its numbers contains nothing', () => {
    expect(isPointInGeofence(50, 10, { ...circle, radius: null })).toBe(false);
    expect(isPointInGeofence(50, 10, { ...polygon, geometry: null })).toBe(false);
    expect(isPointInGeofence(50, 10, { ...circle, type: 'OTHER' })).toBe(false);
  });

  it('a line holds the points within half its width of it', () => {
    expect(isPointInGeofence(50, 10.005, road)).toBe(true);
    expect(isPointInGeofence(50 + north(40), 10.005, road)).toBe(true);
    expect(isPointInGeofence(50 - north(49), 10.005, road)).toBe(true);
    expect(isPointInGeofence(50 + north(60), 10.005, road)).toBe(false);
  });

  it('a line ends in a round cap around its last position', () => {
    expect(isPointInGeofence(50, 10.01 + east(40), road)).toBe(true);
    expect(isPointInGeofence(50, 10.01 + east(60), road)).toBe(false);
    // 40 m past the end and 40 m aside is 57 m from the endpoint.
    expect(isPointInGeofence(50 + north(40), 10.01 + east(40), road)).toBe(false);
    expect(isPointInGeofence(50 + north(30), 10 - east(30), road)).toBe(true);
  });

  it('a bent line holds points along every segment and not inside the bend', () => {
    const bend = line([
      [10, 50],
      [10.01, 50],
      [10.01, 50.01],
    ]);
    expect(isPointInGeofence(50.005, 10.01 + east(40), bend)).toBe(true);
    expect(isPointInGeofence(50 - north(40), 10.005, bend)).toBe(true);
    expect(isPointInGeofence(50.005, 10.005, bend)).toBe(false);
  });

  it('a degenerate segment is a circle around its point', () => {
    const dot = line([
      [10, 50],
      [10, 50],
    ]);
    expect(isPointInGeofence(50 + north(40), 10, dot)).toBe(true);
    expect(isPointInGeofence(50 + north(60), 10, dot)).toBe(false);
  });

  it('measures as the circle does', () => {
    const d = distanceToLine(50.0004, 10.0003, [
      [10, 50],
      [10, 50],
    ]);
    expect(d).toBeCloseTo(haversineDistance(50.0004, 10.0003, 50, 10), 1);
  });

  it('measures across 180° the short way round', () => {
    const dateline = line([
      [179.9999, 0],
      [179.9999, 0.001],
    ]);
    // 0.0002° of longitude at the equator is about 22 m.
    expect(isPointInGeofence(0.0005, -179.9999, dateline)).toBe(true);
    expect(
      distanceToLine(0.0005, -179.9999, dateline.geometry.coordinates as [number, number][])
    ).toBeCloseTo(22.2, 0);
  });

  it('a line across 180° holds only what is near it, from either side of the earth', () => {
    const across = line([
      [179.99, 10],
      [-179.99, 10],
    ]);
    expect(isPointInGeofence(10, 180, across)).toBe(true);
    expect(isPointInGeofence(10, -179.995, across)).toBe(true);
    // On the same parallel at 0°: the segment taken through Greenwich instead.
    expect(isPointInGeofence(10, 0, across)).toBe(false);
    expect(isPointInGeofence(10, 90, across)).toBe(false);
  });

  it('a line missing its width or its positions contains nothing', () => {
    expect(isPointInGeofence(50, 10.005, { ...road, radius: null })).toBe(false);
    expect(isPointInGeofence(50, 10, line([[10, 50]]))).toBe(false);
    expect(isPointInGeofence(50, 10, { ...road, geometry: null })).toBe(false);
  });
});

describe('isPointNearGeofence', () => {
  it('holds a circle out to its band and no further', () => {
    expect(isPointNearGeofence(50 + north(1020), 10, circle, 25)).toBe(true);
    expect(isPointNearGeofence(50 + north(1030), 10, circle, 25)).toBe(false);
  });

  it('holds a polygon within the band of its outline, on the outside', () => {
    expect(isPointNearGeofence(50 - north(20), 10.5, polygon, 25)).toBe(true);
    expect(isPointNearGeofence(50 - north(30), 10.5, polygon, 25)).toBe(false);
  });

  it('holds a line to its width and the band', () => {
    expect(isPointNearGeofence(50 + north(70), 10.005, road, 25)).toBe(true);
    expect(isPointNearGeofence(50 + north(80), 10.005, road, 25)).toBe(false);
  });

  it('holds a point just inside a hole', () => {
    const holed = {
      ...polygon,
      geometry: {
        type: 'Polygon',
        coordinates: [
          polygon.geometry.coordinates[0],
          [
            [10.4, 50.4],
            [10.6, 50.4],
            [10.6, 50.6],
            [10.4, 50.6],
            [10.4, 50.4],
          ],
        ],
      },
    };
    expect(isPointInGeofence(50.4 + north(10), 10.5, holed)).toBe(false);
    expect(isPointNearGeofence(50.4 + north(10), 10.5, holed, 25)).toBe(true);
    expect(isPointNearGeofence(50.5, 10.5, holed, 25)).toBe(false);
  });
});
