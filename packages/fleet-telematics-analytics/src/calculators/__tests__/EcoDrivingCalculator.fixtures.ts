import type { Event } from '../../types/index.js';

export const VEHICLE = 'vehicle-eco-1';

export function tripStartEvent(ts: Date): Event {
  return { vehicleId: VEHICLE, type: 'TRIP_START', timestamp: ts, data: {} };
}

export function tripEndEvent(ts: Date, data: Record<string, unknown>): Event {
  return { vehicleId: VEHICLE, type: 'TRIP_END', timestamp: ts, data };
}

export function harshEvent(
  type: 'HARSH_ACCELERATION' | 'HARSH_BRAKING' | 'HARSH_CORNERING',
  ts: Date
): Event {
  return { vehicleId: VEHICLE, type, timestamp: ts, data: {} };
}
