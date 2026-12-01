import type { GeofenceData } from '../geofences.js';
import type { Event } from '../types/index.js';
import type { GeofenceState } from './geofenceZone.js';

type CreateEvent = (
  vehicleId: string,
  type: Event['type'],
  timestamp: Date,
  data: Record<string, unknown>,
  options?: { lat?: number; lon?: number }
) => Event;

/** The events a vehicle's departure from a zone raises, and the zone dropped from the inside map. */
export function collectExits(
  previousInside: GeofenceState['insideGeofences'],
  currentInsideIds: Set<string>,
  newInsideGeofences: GeofenceState['insideGeofences'],
  geofencesById: Map<string, GeofenceData>,
  events: Event[],
  vehicleId: string,
  timestamp: Date,
  lat: number,
  lon: number,
  createEvent: CreateEvent
): void {
  // Check for exits
  for (const geofenceId of Object.keys(previousInside)) {
    if (!currentInsideIds.has(geofenceId)) {
      const geofence = geofencesById.get(geofenceId);
      const entry = previousInside[geofenceId];

      if (geofence && entry) {
        const enterTime = new Date(entry.enterTime);
        const dwellMinutes = Math.floor((timestamp.getTime() - enterTime.getTime()) / 60000);

        if (geofence.alertOnExit) {
          events.push(
            createEvent(
              vehicleId,
              'GEOFENCE_EXIT',
              timestamp,
              {
                geofenceId: geofence.id,
                geofenceName: geofence.name,
                category: geofence.category,
                dwellMinutes,
                enterTime: entry.enterTime,
              },
              { lat, lon }
            )
          );
        }

        // Check min dwell alert on exit
        if (geofence.alertMinDwell && dwellMinutes < geofence.alertMinDwell) {
          events.push(
            createEvent(
              vehicleId,
              'GEOFENCE_DWELL_MIN',
              timestamp,
              {
                geofenceId: geofence.id,
                geofenceName: geofence.name,
                category: geofence.category,
                dwellMinutes,
                minDwell: geofence.alertMinDwell,
              },
              { lat, lon }
            )
          );
        }
      }

      delete newInsideGeofences[geofenceId];
    }
  }
}
