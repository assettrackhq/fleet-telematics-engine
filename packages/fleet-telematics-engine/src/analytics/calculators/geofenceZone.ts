import type { GeofenceData } from '../geofences.js';
import { isPointInGeofence } from '../geometry.js';
import { localTime } from './engine/selectors.js';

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

/** Whether the zone is watched at `timestamp`, by its days and hours in its own zone. */
export function isGeofenceActiveNow(geofence: GeofenceData, timestamp: Date): boolean {
  if (Number.isNaN(timestamp.getTime())) return false;
  const local = localTime(geofence.timeZone ?? 'UTC', timestamp);
  if (!geofence.activeDays.includes(local.isoDay % 7)) return false;

  if (geofence.activeStartTime && geofence.activeEndTime) {
    const start = minutesOf(geofence.activeStartTime);
    const end = minutesOf(geofence.activeEndTime);
    // Both ends are inside the window; one past midnight (22:00 to 06:00) wraps.
    return start <= end
      ? local.minutes >= start && local.minutes <= end
      : local.minutes >= start || local.minutes <= end;
  }

  return true;
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}
