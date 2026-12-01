// ABOUTME: Wire shapes to engine shapes and back: Position to NormalizedMessage, stored rows to the read API.

import type { Event, IntervalRecord } from 'fleet-telematics-analytics';
import { type SensorDefinitions, sensorReader } from 'fleet-telematics-ingest';
import type {
  DeviceMessage,
  DevicePosition,
  DeviceStats,
  Position,
  TrackPoint,
} from 'fleet-telematics-sdk';
import {
  type NormalizedMessage,
  type TrackPoint as StoredTrackPoint,
  type TelemetryMessage,
  type TelemetryRow,
  type TelemetryStats,
  toIsoUtc,
} from 'fleet-telematics-store';
import type { NewEvent } from './repos/events.js';

type TypedField = 'fuelLevel' | 'batteryVoltage' | 'externalVoltage' | 'mileage';

/** A mapped sensor named like a typed channel replaces what the position carried for it. */
export function applyMappings(
  message: NormalizedMessage,
  definitions?: SensorDefinitions
): NormalizedMessage {
  if (!definitions) return message;
  const reader = sensorReader(message, definitions);
  const fields: TypedField[] = ['fuelLevel', 'batteryVoltage', 'externalVoltage', 'mileage'];
  const mapped: Partial<Record<TypedField, number>> = {};
  for (const field of fields) {
    const value = Object.hasOwn(definitions, field) ? reader.read(field) : null;
    if (typeof value === 'number') mapped[field] = value;
  }
  return { ...message, ...mapped };
}

export function positionToMessage(position: Position): NormalizedMessage {
  return {
    ident: position.ident,
    timestamp: new Date(position.occurredAt),
    lat: position.lat,
    lon: position.lon,
    altitude: position.altitudeM ?? null,
    speed: position.speedKmh ?? null,
    course: position.headingDeg ?? null,
    satellites: position.satellites ?? null,
    hdop: null,
    positionValid: position.valid ?? true,
    ignition: position.ignition ?? null,
    movement: null,
    gsmSignal: null,
    batteryVoltage: null,
    externalVoltage: null,
    fuelLevel: null,
    mileage: position.odometerKm ?? null,
    rawData: position.params ?? {},
  };
}

export function eventToNew(event: Event, tenantId: string, deviceId: string): NewEvent {
  return {
    tenantId,
    deviceId,
    type: event.type,
    occurredAt: event.timestamp,
    endAt: event.endTimestamp,
    lat: event.lat,
    lon: event.lon,
    data: event.ecoScore === undefined ? event.data : { ...event.data, ecoScore: event.ecoScore },
  };
}

/**
 * A finished trip as an interval. The trip calculator reports it as a TRIP_END event whose data holds the
 * start; the interval engine has no trip calculator, so this is what makes `kind=trip` readable.
 */
export function tripInterval(event: Event, tenantId: string): IntervalRecord | null {
  const { startTimestamp, ...metrics } = event.data;
  if (event.type !== 'TRIP_END' || typeof startTimestamp !== 'string') return null;
  return {
    tenantId,
    deviceId: event.vehicleId,
    type: 'trip',
    severity: 'LOW',
    begin: new Date(startTimestamp),
    end: event.timestamp,
    metrics: { ...metrics, ...(event.ecoScore === undefined ? {} : { ecoScore: event.ecoScore }) },
  };
}

export const toTrackPoint = (row: StoredTrackPoint): TrackPoint => ({
  timestamp: toIsoUtc(row.timestamp),
  lat: row.lat,
  lon: row.lon,
  speedKmh: row.speed,
  headingDeg: row.course,
  ignition: row.ignition > 0,
});

export const toDevicePosition = (row: TelemetryRow): DevicePosition => ({
  ...toTrackPoint(row),
  altitudeM: row.altitude,
  satellites: row.satellites,
  fuelLevel: row.fuel_level,
  odometerKm: row.mileage,
  batteryVoltage: row.battery_voltage,
  externalVoltage: row.external_voltage,
});

export const toDeviceMessage = (row: TelemetryMessage): DeviceMessage => ({
  ...toDevicePosition(row),
  sensors: row.sensors,
});

// note: assumes the store reports distance in km, as its message unit does; no store test pins it.
export function toDeviceStats(stats: TelemetryStats | null): DeviceStats {
  if (!stats || stats.points === 0) {
    return {
      points: 0,
      maxSpeedKmh: 0,
      avgSpeedKmh: 0,
      distanceKm: 0,
      engineHours: null,
      firstTimestamp: null,
      lastTimestamp: null,
    };
  }
  return {
    points: stats.points,
    maxSpeedKmh: stats.max_speed,
    avgSpeedKmh: stats.avg_speed,
    distanceKm: stats.distance,
    engineHours: stats.engine_hours,
    firstTimestamp: toIsoUtc(stats.first_timestamp),
    lastTimestamp: toIsoUtc(stats.last_timestamp),
  };
}

/** A live position for the stream, from the message as it was stored. */
export const messageToStreamPosition = (message: NormalizedMessage, ident: string) => ({
  ident,
  timestamp: message.timestamp.toISOString(),
  lat: message.lat ?? 0,
  lon: message.lon ?? 0,
  speedKmh: message.speed ?? 0,
  headingDeg: message.course ?? 0,
  ignition: message.ignition ?? false,
  altitudeM: message.altitude,
  satellites: message.satellites,
  fuelLevel: message.fuelLevel,
  odometerKm: message.mileage,
  batteryVoltage: message.batteryVoltage,
  externalVoltage: message.externalVoltage,
});
