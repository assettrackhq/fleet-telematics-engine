// ABOUTME: The ports the calculators and the interval engine run behind.
// ABOUTME: A host implements EngineContext once; the engine never sees its database, cache or HTTP server.

import type { SensorDefinitions } from 'fleet-telematics-ingest';
import type { AnalysisProfileKind } from './analysis-config/defaults.js';
import type { ResolvedProfile } from './analysis-config/resolve.js';
import type { DriverSpan } from './calculators/engine/drivers.js';
import type { GeofenceShape } from './calculators/engine/selectors.js';

/** What the engine needs to say about itself; pino and fastify loggers satisfy it as is. */
export interface EngineLogger {
  warn(context: object, message: string): void;
}

/**
 * One closed interval, in the engine's own words.
 *
 * `deviceId` is the host's identifier for the tracked asset (a vehicle, in
 * Routly) and `tenantId` the owner of it (an organisation). The host maps this
 * to whatever row it stores.
 */
export interface IntervalRecord {
  tenantId: string;
  deviceId: string;
  /** Who was assigned when it began. Null when nobody was, or the writer does not know. */
  driverId?: string | null;
  type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  calculatorVersion?: number | null;
  begin: Date;
  end: Date;
  partition?: string | null;
  metrics: Record<string, unknown>;
}

/** Running totals per device as of a batch: `odometer`, `engineHours`. */
export type AccumulatorReadings = Map<string, Record<string, number>>;

/**
 * Keyed by device, then by state name: the shape of a batched read, because
 * reading it the other way round silently finds nothing.
 */
export type StatesByDevice<T> = Map<string, Map<string, T>>;

export interface EngineStates {
  getBatch<T>(names: string[], deviceIds: string[]): Promise<StatesByDevice<T>>;
  /** Writes whatever is given, in as few round trips as the host can manage. */
  setBatch(writes: StateWrite[]): Promise<void>;
}

/** One state to store. Omitting the TTL leaves the host's default. */
export interface StateWrite {
  calculatorName: string;
  deviceKey: string;
  state: unknown;
  ttlSeconds?: number;
}

export interface EngineContext {
  log: EngineLogger;
  /** Resolved settings for each device, already merged down the host's inheritance ladder. */
  profiles<K extends AnalysisProfileKind>(
    kind: K,
    deviceIds: string[]
  ): Promise<Map<string, ResolvedProfile<K>>>;
  /** Active geofences of each tenant. A tenant with none may be absent. */
  geofences(tenantIds: string[]): Promise<Map<string, GeofenceShape[]>>;
  /**
   * Who was assigned to each device, newest first, for spans that end at or
   * after `since` (or have not ended).
   */
  driverSpans(deviceIds: string[], since: Date): Promise<Map<string, DriverSpan[]>>;
  /** What each device's sensor names mean. Devices without an entry use the built-in names. */
  sensorDefinitions(deviceIds: string[]): Promise<Map<string, SensorDefinitions>>;
  states: EngineStates;
  intervals: {
    /** Idempotent: a record already stored (same device, type, partition, begin) is skipped. */
    write(records: IntervalRecord[]): Promise<void>;
  };
}
