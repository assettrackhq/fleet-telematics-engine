// ABOUTME: The shapes a telemetry store reads and writes, with no storage engine attached.
// ABOUTME: They lived inside the ClickHouse plugin, so the Postgres backend imported its own contract from its rival.

/** One stored position, flattened: column names are the storage's, not the protocol's. */
export interface TelemetryRow {
  ident: string;
  timestamp: string;
  lat: number;
  lon: number;
  speed: number;
  course: number;
  ignition: number;
  /*
   * Optional measurements are null where the tracker sent nothing, rather than
   * a zero: a fabricated 0 V reads as a flat battery and a 0 fuel level as an
   * empty tank. (The Postgres backend still stores 0 until its baseline lands.)
   */
  fuel_level: number | null;
  mileage: number | null;
  altitude: number | null;
  satellites: number | null;
  hdop: number | null;
  gsm_signal: number | null;
  battery_voltage: number | null;
  external_voltage: number | null;
}

/** What a period adds up to, answered by the store rather than by reading every row. */
export interface TelemetryStats {
  points: number;
  max_speed: number;
  avg_speed: number;
  distance: number;
  /** Highest minus lowest of the tracker's own engine-hours counter; null when it reports none. */
  engine_hours: number | null;
  first_timestamp: string;
  last_timestamp: string;
  first_fuel: number;
  last_fuel: number;
  avg_fuel?: number;
  fuel_points?: number;
  /** Not set by the store; added by the caller from the refuel events. */
  fuel_consumed?: number;
}

/** A position reduced to what a line on a map needs. */
export interface TrackPoint {
  timestamp: string;
  lat: number;
  lon: number;
  speed: number;
  course: number;
  ignition: number;
}

export interface TrackOptions {
  limit?: number;
  /** Thin the track server-side: a month of driving is more points than any map can draw. */
  sampling?: boolean;
}

/**
 * A stored message with its open half: every numeric parameter the device sent
 * that no typed column holds, by the provider's own name (`can.engine.rpm`).
 * Timestamps are ISO-8601 UTC with a `Z`, on both backends.
 */
export interface TelemetryMessage extends TelemetryRow {
  sensors: Record<string, number>;
}

export interface MessageQuery {
  limit: number;
  /**
   * Exclusive upper bound, for paging newest-first: the timestamp of the last
   * row already seen. `(ident, timestamp)` identifies a point, so the time
   * alone is a complete cursor.
   */
  before?: Date;
  /** Every condition must hold; a message without the key never matches. */
  where?: MessageCondition[];
}

/** The typed columns a series can aggregate. */
export type SeriesColumn = Exclude<keyof TelemetryRow, 'ident' | 'timestamp'>;

/** One line on a chart: a typed column, or a key of the open sensor map. */
export type SeriesSource = { key: string; column: SeriesColumn } | { key: string; sensor: string };

/** One comparison of the message log's filter, against a column or a map key. */
export type MessageCondition = SeriesSource & {
  op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq';
  value: number;
};

export interface SeriesStats {
  avg: number;
  min: number;
  max: number;
}

/** One bucket of a series; a key the bucket holds no reading for is absent. */
export interface SeriesBucket {
  /** Bucket start, ISO-8601 UTC. */
  timestamp: string;
  values: Record<string, SeriesStats>;
}

export { fuelBucketKey } from './fuelBucketKey.js';
export type { IntervalStats, StatReading, StatWindow } from './intervalStats.js';
export { MAX_GAP_SECONDS } from './intervalStats.js';
export type { NormalizedMessage } from './message.js';
export { messageToRow, normalizeCourse, normalizeSpeed } from './messageRow.js';
export type { SqlClient, StoreLogger } from './ports.js';
export type {
  DeviceActivity,
  DeviceActivityFilter,
  FuelBucketRow,
  FuelIdentBucket,
  TelemetryStore,
} from './store.js';
export {
  formatDateTimeUtc,
  normalizeIdentList,
  parseTelemetryTimestamp,
  toIsoUtc,
  withUtcZone,
} from './time.js';
