import type { GeofenceData } from '../geofences.js';
import { isPointInGeofence } from '../geometry.js';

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

/** The same containment the interval engine uses, so both read a zone's holes and parts alike. */
export function isPointInsideGeofence(lat: number, lon: number, geofence: GeofenceData): boolean {
  return isPointInGeofence(lat, lon, geofence);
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
