import type { GeofenceData, GeoJSONPolygon } from '../geofences.js';
import { isPointInCircle, isPointInPolygon } from '../geometry.js';

/**
 * State for tracking vehicle position in geofences
 */
export interface GeofenceState {
  [key: string]: unknown; // Index signature for Record<string, unknown> compatibility
  // Map of geofenceId -> entry info
  insideGeofences: Record<
    string,
    {
      enterTime: string;
      enterLat: number;
      enterLon: number;
      lastAlertedDwell?: number;
      lastSpeedingAlert?: string; // ISO timestamp of last speeding alert (debounce)
    }
  >;
  // Loaded geofence configurations (injected by ConfigLoader)
  geofences?: GeofenceData[];
}

export function isPointInsideGeofence(lat: number, lon: number, geofence: GeofenceData): boolean {
  if (geofence.type === 'CIRCLE') {
    // Null checks, not falsy: a circle on the equator or the prime
    // meridian reads 0, and 0 is a place. (Radius 0 cannot occur — the
    // schema floors it at 10 m — but a missing radius still must not match.)
    if (geofence.centerLat == null || geofence.centerLon == null || geofence.radius == null) {
      return false;
    }
    return isPointInCircle(lat, lon, geofence.centerLat, geofence.centerLon, geofence.radius);
  }

  if (geofence.type === 'POLYGON' && geofence.geometry) {
    const geo = geofence.geometry as GeoJSONPolygon;
    if (geo.type === 'Polygon' && geo.coordinates?.[0]) {
      return isPointInPolygon(lat, lon, geo.coordinates[0]);
    }
  }

  return false;
}

export function isGeofenceActiveNow(geofence: GeofenceData, timestamp: Date): boolean {
  const dayOfWeek = timestamp.getUTCDay();
  if (!geofence.activeDays.includes(dayOfWeek)) return false;

  if (geofence.activeStartTime && geofence.activeEndTime) {
    const timeStr = timestamp.toISOString().slice(11, 16);
    if (geofence.activeStartTime <= geofence.activeEndTime) {
      if (timeStr < geofence.activeStartTime || timeStr > geofence.activeEndTime) {
        return false;
      }
    } else {
      // Overnight span (e.g., 22:00 to 06:00)
      // Active if time >= start OR time <= end
      // Inactive if time > end AND time < start
      if (timeStr > geofence.activeEndTime && timeStr < geofence.activeStartTime) {
        return false;
      }
    }
  }

  return true;
}
