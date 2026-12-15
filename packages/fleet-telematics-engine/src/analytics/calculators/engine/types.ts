import type { NormalizedMessage } from '../../../ingest/index.js';
import type { GpsHarshState } from './gpsHarshState.js';
import type { PartitionedState } from './partitions.js';
import type { ZoneMemory } from './zoneTracking.js';

export interface VehicleMessages {
  vehicleId: string;
  organizationId: string;
  /** Ascending by timestamp — the runner reads them as a sequence. */
  messages: NormalizedMessage[];
}

/**
 * A lifecycle transition, in the shape the alert pipeline already consumes.
 *
 * `onStart` and `onEnd` are how a calculator asks to be told about itself, and
 * the pipeline that fans out to in-app, email, webhook and push is written
 * against events. Rather than build a second delivery path, a transition is
 * handed over looking like one — the rule's `eventType` is the calculator slug,
 * suffixed so a fleet can be told when a trip starts without being told when
 * every trip ends.
 */
export interface IntervalTransition {
  id: string;
  vehicleId: string;
  type: string;
  timestamp: Date;
  lat?: number | null;
  lon?: number | null;
  data: Record<string, unknown>;
}

export interface EngineResult {
  intervalsWritten: number;
  /** Ready for `AlertPipeline.process`. Empty unless a calculator asked. */
  transitions: IntervalTransition[];
}

/** One Redis state write, queued during the pass and flushed after. */
export interface EngineStateWrite {
  calculatorName: string;
  deviceKey: string;
  state: PartitionedState | GpsHarshState | ZoneMemory;
  ttlSeconds: number;
}
