/**
 * Types for GeofenceService
 */

export interface GeofenceData {
  id: string;
  name: string;
  type: 'POLYGON' | 'CIRCLE' | 'LINE';
  geometry: unknown;
  centerLat: number | null;
  centerLon: number | null;
  radius: number | null;
  category: string;
  speedLimit: number | null;
  alertOnEnter: boolean;
  alertOnExit: boolean;
  alertMinDwell: number | null;
  alertMaxDwell: number | null;
  activeStartTime: string | null;
  activeEndTime: string | null;
  /** Days the zone is watched, 0 for Sunday, in `timeZone`. */
  activeDays: number[];
  /** The IANA zone `activeDays` and the active hours are read in; UTC when absent. */
  timeZone?: string | null;
  applyToAll: boolean;
}

export interface GeofenceMatch {
  geofence: GeofenceData;
  distance?: number; // Distance from center (for circles) or edge (for polygons)
}

export interface VehicleGeofenceState {
  vehicleId: string;
  geofenceId: string;
  enterTime: Date;
  lastSeenTime: Date;
  enterLat: number;
  enterLon: number;
}

export interface GeofenceCheckResult {
  vehicleId: string;
  lat: number;
  lon: number;
  timestamp: Date;
  insideGeofences: GeofenceMatch[];
  enteredGeofences: GeofenceData[];
  exitedGeofences: GeofenceData[];
  dwellAlerts: {
    geofence: GeofenceData;
    dwellMinutes: number;
    alertType: 'MIN' | 'MAX';
  }[];
  speedingInZone: {
    geofence: GeofenceData;
    currentSpeed: number;
    zoneSpeedLimit: number;
  }[];
}

export interface GeoJSONPolygon {
  type: 'Polygon';
  coordinates: [number, number][][];
}
