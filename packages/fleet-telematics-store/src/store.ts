import type {
  MessageQuery,
  SeriesBucket,
  SeriesSource,
  TelemetryMessage,
  TelemetryRow,
  TelemetryStats,
  TrackOptions,
  TrackPoint,
} from './index.js';
import type { IntervalStats, StatWindow } from './intervalStats.js';
import type { NormalizedMessage } from './message.js';

/**
 * One device's fuel readings in one bucket, what the store holds. The litres
 * burnt are not here: they need the refuel events, which the store does not
 * have (`fuelConsumed` in fleet-telematics-analytics, applied by the caller).
 */
export interface FuelIdentBucket {
  ident: string;
  bucket: string;
  first_fuel: number;
  last_fuel: number;
  distance: number;
  avg_fuel: number;
  fuel_points: number;
}

/** A bucket after the callers' consumption has been added and the devices summed. */
export interface FuelBucketRow {
  bucket: string;
  fuel_consumed: number;
  distance: number;
  avg_fuel: number;
  fuel_points: number;
}

/** Narrows `getDeviceActivity` in the store, so the caller never receives idents it would discard. */
export interface DeviceActivityFilter {
  /** Only these idents. An empty list matches none. */
  idents?: string[];
  /** Every ident but these. */
  excluding?: string[];
}

export interface DeviceActivity {
  ident: string;
  messages: number;
  lastSeen: string;
  maxSpeed: number;
}

export interface TelemetryStore {
  insert(message: NormalizedMessage): Promise<void>;
  insertBatch(messages: NormalizedMessage[]): Promise<void>;
  messageToRow(message: NormalizedMessage): Record<string, unknown>;
  getLatestPositionByIdent(ident: string): Promise<TelemetryRow | null>;
  getLatestPositionsByIdentBulk(idents: string[]): Promise<Map<string, TelemetryRow>>;
  getRange(ident: string, from: Date, to: Date, limit?: number): Promise<TelemetryRow[]>;
  /**
   * Stored messages in `[from, to]`, newest first, each with its open sensor
   * map. `getRange` leaves the map out because the calculator replay reading
   * it has no use for it, and on ClickHouse an unread column costs nothing.
   */
  getMessagesByIdent(
    ident: string,
    from: Date,
    to: Date,
    query: MessageQuery
  ): Promise<TelemetryMessage[]>;
  /** Avg/min/max per bucket of `bucketSeconds` over `[from, to)`, oldest first. */
  getSeriesByIdent(
    ident: string,
    sources: SeriesSource[],
    from: Date,
    to: Date,
    bucketSeconds: number
  ): Promise<SeriesBucket[]>;
  /**
   * One sensor's statistics over each window (#265), by window key. A window
   * that held no reading has no entry.
   */
  getIntervalStatsByIdent(windows: StatWindow[]): Promise<Map<string, IntervalStats>>;
  getStatsByIdent(ident: string, from: Date, to: Date): Promise<TelemetryStats | null>;
  /**
   * Read from the hourly rollup, so the window's edges round out to whole hours.
   * `fuel_consumed` is not set: add it with the refuel events (`fuelConsumed`).
   */
  getStatsByIdentBulk(idents: string[], from: Date, to: Date): Promise<Map<string, TelemetryStats>>;
  getTrackByIdent(
    ident: string,
    from: Date,
    to: Date,
    options?: TrackOptions
  ): Promise<TrackPoint[]>;
  /** Per device and bucket, oldest first within a device. Hour-grained: see `getStatsByIdentBulk`. */
  getFuelBuckets(
    idents: string[],
    from: Date,
    to: Date,
    bucket: 'day' | 'week'
  ): Promise<FuelIdentBucket[]>;
  /** Reporting devices within the look-back window, most messages first. */
  getDeviceActivity(days: number, filter?: DeviceActivityFilter): Promise<DeviceActivity[]>;
  /** Match the store's week boundary when merging norm and measured buckets. */
  fuelBucketKey(day: string, bucket: 'day' | 'week'): string;
}
