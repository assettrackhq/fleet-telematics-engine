import type { SensorDefinitions } from 'fleet-telematics-ingest';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import {
  detectGpsHarsh,
  GPS_HARSH_SLUGS,
  type GpsHarshDetection,
  type GpsHarshRow,
  hasHarshSensor,
  scoreGpsHarsh,
  toActivityRow,
} from './gpsHarsh.js';
import type { Scoring } from './schema.js';

/**
 * The GPS harsh fallback's memory between webhook batches.
 *
 * A webhook often carries one message per vehicle, so a detector that only
 * pairs messages inside the batch never has a pair at all. `HarshEventCalculator`
 * kept the last speed and course in its Redis state for exactly this reason;
 * this is the same memory for the bridge, stored beside the engine's own
 * calculator states and written in the same round trip.
 *
 * Own key, outside the `interval:` namespace: that prefix is every calculator's
 * PartitionedState, and a fleet is free to name a calculator anything.
 */
export const GPS_HARSH_STATE_KEY = 'gps-harsh-fallback';

/**
 * Quiet time a criterion needs before it fires again — the old calculator's
 * `COOLDOWN_MS`. Measured from the last detection rather than the last write,
 * so a brake that keeps reading harsh for seven seconds at 1 Hz is one
 * manoeuvre and one row, not a row every five seconds for as long as it lasts.
 */
const GPS_HARSH_COOLDOWN_MS = 5000;

export interface GpsHarshState {
  /** The last reading with a speed. ISO time, because it travels as JSON. */
  last?: { at: string; speed: number; course: number | null };
  /** Per slug, the last time it detected anything (ISO). */
  seen?: Partial<Record<GpsHarshDetection['slug'], string>>;
}

export interface GpsHarshStep {
  state: GpsHarshState;
  /** Detections past the cooldown: each one is a row to write. */
  detections: GpsHarshDetection[];
}

/**
 * One message through the fallback: pair it with the remembered reading,
 * drop what is still cooling down, remember this one.
 *
 * Pure, and the state it returns is plain JSON — the same object round-trips
 * through Redis between batches without a rehydrate step.
 */
export function stepGpsHarsh(state: GpsHarshState, message: NormalizedMessage): GpsHarshStep {
  // No speed, nothing to difference; the old calculator kept its memory and
  // waited for the next reading rather than forgetting the last good one.
  if (message.speed === null) return { state, detections: [] };

  const at = message.timestamp.getTime();
  // A redelivered or late batch: pairing backwards in time measures nothing,
  // and taking it as the new "last" would pair the next live message across
  // the gap.
  if (state.last && at <= new Date(state.last.at).getTime()) return { state, detections: [] };

  const seen = { ...(state.seen ?? {}) };
  const detections: GpsHarshDetection[] = [];

  if (state.last) {
    const previous = {
      timestamp: new Date(state.last.at),
      speed: state.last.speed,
      course: state.last.course,
    };
    for (const detection of detectGpsHarsh(previous, message)) {
      const lastSeen = seen[detection.slug];
      const coolingDown =
        lastSeen !== undefined && at - new Date(lastSeen).getTime() < GPS_HARSH_COOLDOWN_MS;
      seen[detection.slug] = message.timestamp.toISOString();
      if (!coolingDown) detections.push(detection);
    }
  }

  return {
    state: {
      last: {
        at: message.timestamp.toISOString(),
        speed: message.speed,
        // A reading without a heading keeps the last one, as the old
        // calculator did, so one missing course does not blind cornering.
        course: message.course ?? state.last?.course ?? null,
      },
      seen,
    },
    detections,
  };
}

/**
 * One vehicle's fallback for one batch: which criteria it writes, the memory
 * it started from, and the memory it ends with.
 *
 * Null when there is nothing to do: a vehicle with a `harshEvent`
 * sensor defined belongs to the device path for every message — so a harsh
 * stop is never written twice — and one with no scored harsh criterion has
 * nothing to write.
 */
export class GpsHarshFallback {
  private current: GpsHarshState;

  private constructor(
    private readonly loaded: GpsHarshState,
    private readonly criteria: Map<string, Scoring>
  ) {
    this.current = loaded;
  }

  static for(
    calculators: ReadonlyArray<{ slug: string; scoring: Scoring | null | undefined }>,
    definitions: SensorDefinitions | undefined,
    loaded: GpsHarshState | undefined
  ): GpsHarshFallback | null {
    if (hasHarshSensor(definitions)) return null;
    const criteria = new Map<string, Scoring>();
    for (const c of calculators) {
      if (c.scoring && GPS_HARSH_SLUGS.has(c.slug)) criteria.set(c.slug, c.scoring);
    }
    return criteria.size > 0 ? new GpsHarshFallback(loaded ?? {}, criteria) : null;
  }

  /** This message's harsh moves, scored against the criteria's own tiers. */
  step(message: NormalizedMessage): GpsHarshRow[] {
    const { state, detections } = stepGpsHarsh(this.current, message);
    this.current = state;
    return detections.flatMap((detection) => {
      const scoring = this.criteria.get(detection.slug);
      return scoring ? [toActivityRow(scoreGpsHarsh(detection, scoring), message)] : [];
    });
  }

  get state(): GpsHarshState {
    return this.current;
  }

  /** Whether the memory moved — an unchanged one is not written back. */
  get changed(): boolean {
    return this.current !== this.loaded;
  }

  /** The memory as a `setStatesBatch` entry, beside the calculators' own. */
  stateWrite(deviceKey: string, ttlSeconds: number) {
    return { calculatorName: GPS_HARSH_STATE_KEY, deviceKey, state: this.current, ttlSeconds };
  }
}
