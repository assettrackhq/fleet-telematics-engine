// ABOUTME: The extra ports for the jobs that run on a timer or on request: sweeper, connectivity, backfill.
// ABOUTME: Kept apart from EngineContext so the per-message path asks the host for nothing it does not use.

import type { TelemetryRow } from '../store/index.js';
import type { EngineContext } from './context.js';

/** A device that is expected to report: it has a tracker and is not archived. */
export interface TrackedDevice {
  deviceId: string;
  tenantId: string;
  /** The tracker's identifier in telemetry storage. */
  ident: string | null;
}

/** A stretch with no message at all, between the two messages around it. */
export interface Silence {
  begin: Date;
  end: Date;
}

/** The stretch of time one tracker answered for a device. */
export interface IdentWindow {
  ident: string;
  from: Date;
  to: Date;
}

export interface JobContext extends EngineContext {
  devices: {
    /** Every device that has a tracker and is still in service. */
    tracked(): Promise<TrackedDevice[]>;
    get(deviceId: string): Promise<{ deviceId: string; tenantId: string } | null>;
    /** Each tracker the device had inside the range, so a swap replays both. */
    identWindows(deviceId: string, from: Date, to: Date): Promise<IdentWindow[]>;
  };
  telemetry: {
    latestPositions(idents: string[]): Promise<Map<string, TelemetryRow>>;
    range(ident: string, from: Date, to: Date): Promise<TelemetryRow[]>;
    /**
     * For each ident, every gap of at least `atLeastS` seconds between two
     * consecutive messages, the earlier of them at or after that ident's date,
     * oldest first. Any message counts, with a valid fix or without.
     */
    silences(after: Map<string, Date>, atLeastS: number): Promise<Map<string, Silence[]>>;
  };
  intervals: EngineContext['intervals'] & {
    /**
     * Removes what the engine wrote for the device where it overlaps the range,
     * and returns how many. Intervals derived from an event belong to that event
     * and stay.
     */
    removeEngineWritten(deviceId: string, from: Date, to: Date): Promise<number>;
  };
}
