// ABOUTME: Wire types of the engine's HTTP API v1; the server imports these type-only so the two cannot drift.
// ABOUTME: Times are ISO-8601 UTC strings; units are in the field names.

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** `{ error: { code, message } }`, the body of every non-2xx answer. */
export interface ApiErrorBody {
  error: { code: string; message: string };
}

/** One page of a list; `nextCursor` is null on the last one. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Tenant {
  id: string;
  name: string;
  createdAt: string;
  /** Secret the provider webhooks of this tenant authenticate with (flespi token, traccar secret). */
  ingestSecret: string;
}

/** The key is shown once, in this answer. */
export interface CreatedTenant extends Tenant {
  apiKey: string;
}

export interface DeviceInput {
  label?: string | null;
  /** How raw parameters map to engine sensors, by sensor name. */
  sensors?: Record<string, Json>;
  /** Analysis thresholds; anything left out falls back to `GET /v1/profile/defaults`. */
  profile?: Record<string, Json>;
  /** Free JSON the engine returns untouched. */
  metadata?: Json;
}

export interface Device {
  id: string;
  ident: string;
  label: string | null;
  sensors: Record<string, Json>;
  profile: Record<string, Json>;
  metadata: Json;
  createdAt: string;
  updatedAt: string;
}

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: number[][][];
}

export type GeofenceInput =
  | { name?: string; type: 'circle'; lat: number; lon: number; radiusM: number }
  | { name?: string; type: 'polygon'; geometry: GeoJsonPolygon };

export type Geofence = GeofenceInput & { id: string; createdAt: string };

export interface Position {
  ident: string;
  occurredAt: string;
  lat: number;
  lon: number;
  speedKmh?: number;
  headingDeg?: number;
  altitudeM?: number;
  satellites?: number;
  valid?: boolean;
  ignition?: boolean;
  odometerKm?: number;
  /** The device's raw parameter map; sensor mappings read from it. */
  params?: Record<string, Json>;
}

export interface PositionsRequest {
  positions: Position[];
}

export interface IngestResult {
  /** Positions stored for known devices. */
  accepted: number;
  /** Idents with no registered device: stored, but no calculator ran. */
  unmatched: string[];
  intervals: number;
  events: number;
}

export interface TrackPoint {
  timestamp: string;
  lat: number;
  lon: number;
  speedKmh: number;
  headingDeg: number;
  ignition: boolean;
}

export interface DevicePosition extends TrackPoint {
  altitudeM: number | null;
  satellites: number | null;
  fuelLevel: number | null;
  odometerKm: number | null;
  batteryVoltage: number | null;
  externalVoltage: number | null;
}

export interface DeviceMessage extends DevicePosition {
  /** Every numeric parameter no typed field holds, by the provider's name. */
  sensors: Record<string, number>;
}

export interface DeviceStats {
  points: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  distanceKm: number;
  engineHours: number | null;
  /** Null when the device sent nothing in the range. */
  firstTimestamp: string | null;
  lastTimestamp: string | null;
}

/** A closed span: a trip, an idle stretch, a speeding episode, a geofence visit. */
export interface Interval {
  id: string;
  ident: string;
  kind: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  begin: string;
  end: string;
  partition: string | null;
  metrics: Record<string, Json>;
}

/** A point or span fact from the event calculators: harsh braking, refuel, trip end. */
export interface EngineEvent {
  id: string;
  ident: string;
  type: string;
  timestamp: string;
  endTimestamp: string | null;
  lat: number | null;
  lon: number | null;
  data: Record<string, Json>;
}

export interface WebhookInput {
  url: string;
  secret: string;
  /** Interval kinds and event types to deliver; all when omitted. */
  kinds?: string[];
}

export interface Webhook {
  id: string;
  url: string;
  kinds: string[] | null;
  createdAt: string;
}

/** The body of a webhook delivery. */
export type WebhookPayload =
  | { type: 'interval'; data: Interval }
  | { type: 'event'; data: EngineEvent };

/** One message of `GET /v1/stream`. */
export type StreamMessage =
  | { event: 'position'; data: DevicePosition & { ident: string } }
  | { event: 'interval'; data: Interval }
  | { event: 'event'; data: EngineEvent };

export interface TimeRange {
  from?: string | Date;
  to?: string | Date;
}

export interface MessagesQuery extends TimeRange {
  limit?: number;
  cursor?: string;
}

export interface IntervalsQuery extends TimeRange {
  ident?: string;
  kind?: string;
  cursor?: string;
  limit?: number;
}

export interface EventsQuery extends TimeRange {
  ident?: string;
  type?: string;
  cursor?: string;
  limit?: number;
}
