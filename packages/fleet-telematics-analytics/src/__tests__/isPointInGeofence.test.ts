import { describe, expect, it } from 'vitest';
import { isPointInGeofence } from '../geometry.js';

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

describe('isPointInGeofence', () => {
  it('reads a polygon ring as [lon, lat]', () => {
    expect(isPointInGeofence(50.5, 10.5, polygon)).toBe(true);
    expect(isPointInGeofence(10.5, 50.5, polygon)).toBe(false);
  });

  it('a circle holds the points within its radius', () => {
    expect(isPointInGeofence(50.001, 10, circle)).toBe(true);
    expect(isPointInGeofence(50.1, 10, circle)).toBe(false);
  });

  it('a shape missing its numbers contains nothing', () => {
    expect(isPointInGeofence(50, 10, { ...circle, radius: null })).toBe(false);
    expect(isPointInGeofence(50, 10, { ...polygon, geometry: null })).toBe(false);
    expect(isPointInGeofence(50, 10, { ...circle, type: 'OTHER' })).toBe(false);
  });
});
