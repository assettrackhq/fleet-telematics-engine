import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event } from '../types/index.js';
import { BaseCalculator } from './BaseCalculator.js';
import { collectExits } from './geofenceExits.js';
import { type GeofenceState, isGeofenceActiveNow, isPointInsideGeofence } from './geofenceZone.js';

// Minimum interval between speeding alerts for the same geofence (5 minutes)
const SPEEDING_ALERT_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * GeofenceCalculator
 * Tracks vehicle entry/exit from geofences and generates events
 */
class GeofenceCalculator extends BaseCalculator {
  readonly name = 'geofence';

  getInitialState(): GeofenceState {
    return { insideGeofences: {} };
  }

  rehydrateState(state: Record<string, unknown>): GeofenceState {
    const s = state as GeofenceState;
    return {
      insideGeofences: s.insideGeofences || {},
      geofences: s.geofences,
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const geofenceState = state as GeofenceState;
    const events: Event[] = [];

    // Skip if no valid position or no geofences configured
    if (!this.isValidPosition(message) || !geofenceState.geofences?.length) {
      return { events, newState: geofenceState };
    }

    const geofencesById = new Map(geofenceState.geofences.map((g) => [g.id, g]));

    const lat = message.lat!;
    const lon = message.lon!;
    const timestamp = new Date(message.timestamp);
    const speed = message.speed ?? 0;

    const currentInsideIds = new Set<string>();
    const newInsideGeofences = { ...geofenceState.insideGeofences };

    for (const geofence of geofenceState.geofences) {
      if (!isGeofenceActiveNow(geofence, timestamp)) continue;

      const inside = isPointInsideGeofence(lat, lon, geofence);

      if (inside) {
        currentInsideIds.add(geofence.id);
        const prevEntry = geofenceState.insideGeofences[geofence.id];

        if (!prevEntry) {
          // Vehicle entered geofence
          if (geofence.alertOnEnter) {
            events.push(
              this.createEvent(
                vehicleId,
                'GEOFENCE_ENTER',
                timestamp,
                {
                  geofenceId: geofence.id,
                  geofenceName: geofence.name,
                  category: geofence.category,
                },
                { lat, lon }
              )
            );
          }
          newInsideGeofences[geofence.id] = {
            enterTime: timestamp.toISOString(),
            enterLat: lat,
            enterLon: lon,
          };
        } else {
          // Check dwell time alerts
          const enterTime = new Date(prevEntry.enterTime);
          const dwellMinutes = Math.floor((timestamp.getTime() - enterTime.getTime()) / 60000);
          const lastAlerted = prevEntry.lastAlertedDwell || 0;

          if (geofence.alertMaxDwell && dwellMinutes >= geofence.alertMaxDwell) {
            // Only alert once per max dwell threshold
            if (lastAlerted < geofence.alertMaxDwell) {
              events.push(
                this.createEvent(
                  vehicleId,
                  'GEOFENCE_DWELL_MAX',
                  timestamp,
                  {
                    geofenceId: geofence.id,
                    geofenceName: geofence.name,
                    category: geofence.category,
                    dwellMinutes,
                    maxDwell: geofence.alertMaxDwell,
                  },
                  { lat, lon }
                )
              );
              newInsideGeofences[geofence.id] = { ...prevEntry, lastAlertedDwell: dwellMinutes };
            }
          }

          // Check speeding in zone (with debounce to prevent duplicate alerts)
          if (geofence.speedLimit && speed > geofence.speedLimit) {
            const lastAlert = prevEntry.lastSpeedingAlert
              ? new Date(prevEntry.lastSpeedingAlert).getTime()
              : 0;
            const timeSinceLastAlert = timestamp.getTime() - lastAlert;

            if (timeSinceLastAlert >= SPEEDING_ALERT_COOLDOWN_MS) {
              events.push(
                this.createEvent(
                  vehicleId,
                  'GEOFENCE_SPEEDING',
                  timestamp,
                  {
                    geofenceId: geofence.id,
                    geofenceName: geofence.name,
                    category: geofence.category,
                    currentSpeed: speed,
                    zoneSpeedLimit: geofence.speedLimit,
                  },
                  { lat, lon }
                )
              );
              // Update last speeding alert time
              newInsideGeofences[geofence.id] = {
                ...prevEntry,
                lastSpeedingAlert: timestamp.toISOString(),
              };
            }
          }
        }
      }
    }

    // Check for exits
    collectExits(
      geofenceState.insideGeofences,
      currentInsideIds,
      newInsideGeofences,
      geofencesById,
      events,
      vehicleId,
      timestamp,
      lat,
      lon,
      (...args) => this.createEvent(...args)
    );

    return {
      events,
      newState: {
        ...geofenceState,
        insideGeofences: newInsideGeofences,
      },
    };
  }
}

export const geofenceCalculator = new GeofenceCalculator();
