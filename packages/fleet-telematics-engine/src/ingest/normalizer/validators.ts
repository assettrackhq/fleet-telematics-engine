import { VALIDATION_LIMITS } from '../constants/trackerPresets.js';

export function normalizeTimestamp(timestamp: number): Date | null {
  if (!timestamp || typeof timestamp !== 'number') {
    return null;
  }

  const ms = timestamp * 1000;
  const now = Date.now();

  // Reject timestamps too far in the future
  if (ms > now + VALIDATION_LIMITS.MAX_FUTURE_TIMESTAMP_MS) {
    return null;
  }

  // Reject timestamps before year 2000 (likely invalid)
  if (ms < 946684800000) {
    return null;
  }

  return new Date(ms);
}

export function validateLatitude(lat: unknown): number | null {
  if (typeof lat !== 'number' || Number.isNaN(lat)) {
    return null;
  }
  if (lat < VALIDATION_LIMITS.MIN_LATITUDE || lat > VALIDATION_LIMITS.MAX_LATITUDE) {
    return null;
  }
  return lat;
}

export function validateLongitude(lon: unknown): number | null {
  if (typeof lon !== 'number' || Number.isNaN(lon)) {
    return null;
  }
  if (lon < VALIDATION_LIMITS.MIN_LONGITUDE || lon > VALIDATION_LIMITS.MAX_LONGITUDE) {
    return null;
  }
  return lon;
}

export function isNullIsland(lat: number | null, lon: number | null): boolean {
  return lat === 0 && lon === 0;
}
