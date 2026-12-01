import { isPointInGeofence } from '../../geometry.js';
import type { SensorDefinitions } from 'fleet-telematics-ingest';
import { sensorReader } from 'fleet-telematics-ingest';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorState } from './runner.js';
import type { Partition } from './schema.js';
import type { GeofenceShape } from './selectors.js';

/**
 * A calculator's state, keyed by what its intervals are about.
 *
 * Always this shape, even for the calculators that have one interval at a time
 * — those use a single reserved key. One shape means one thing to serialise
 * and one thing to read back, rather than two that a future change has to keep
 * in step.
 */
export type PartitionedState = Record<string, CalculatorState>;

/** The key an unpartitioned calculator uses. Empty, so it cannot collide. */
export const UNPARTITIONED = '';

export interface PartitionContext {
  message: NormalizedMessage;
  geofences: GeofenceShape[];
  definitions?: SensorDefinitions;
  accumulators?: Record<string, number>;
  /** Computed once per message by the caller; worked out here when absent. */
  inside?: string[];
}

/**
 * Which parallel intervals to evaluate this message against.
 *
 * Two sources, and the second is the one that is easy to forget: the partitions
 * the vehicle is in *now*, and the partitions it still has an interval open in.
 * Without the second, a vehicle that drives out of a depot is never evaluated
 * against that depot again — so the visit stays open for ever and the row is
 * never written. The interval closes because it is evaluated and found
 * inactive, which cannot happen if it is not evaluated at all.
 */
export function partitionsFor(
  partitionBy: Partition | null,
  state: PartitionedState,
  context: PartitionContext
): string[] {
  if (partitionBy === null) return [UNPARTITIONED];

  const keys = new Set(Object.keys(state));
  for (const key of current(partitionBy, context)) keys.add(key);

  // A vehicle sitting outside every geofence with nothing open has nothing to
  // evaluate, which is the common case and worth not allocating for.
  return [...keys];
}

/** The geofences containing this message's position. Exported so the selector
 *  can reuse the answer rather than recomputing the same geometry per
 *  partition — a fleet with a hundred zones would otherwise test every one of
 *  them once to choose the partitions and once again inside each pass. */
export function geofencesContaining(
  message: NormalizedMessage,
  geofences: GeofenceShape[]
): string[] {
  const { lat, lon } = message;
  // No fix is not "outside": guessing would close a visit every time the sky
  // is obstructed and open a new one when it clears.
  if (lat === null || lon === null) return [];

  return geofences
    .filter((geofence) => isPointInGeofence(lat, lon, geofence))
    .map((geofence) => geofence.id);
}

/** The partitions the vehicle is in as of this message. */
function current(partitionBy: Partition, context: PartitionContext): string[] {
  if (partitionBy.type === 'geofence') {
    return context.inside ?? geofencesContaining(context.message, context.geofences);
  }

  const value = sensorReader(context.message, context.definitions, context.accumulators).read(
    partitionBy.sensor
  );

  // Null is "this message says nothing about which partition", not a partition
  // called null — a trailer sensor that drops out mid-journey should leave the
  // interval it opened alone rather than starting one under a new name.
  if (value === null || typeof value === 'boolean') return [];
  return [String(value)];
}

/** Whether any partition has an interval open. */
export function hasOpen(state: PartitionedState | undefined): boolean {
  return Object.values(state ?? {}).some((partition) => partition.openedAt);
}

/**
 * Drops partitions that have nothing left to remember.
 *
 * A fleet with a thousand geofences would otherwise accumulate a key per
 * geofence per vehicle for ever, in a document that is read and written on
 * every webhook.
 */
export function prune(state: PartitionedState): PartitionedState {
  const kept: PartitionedState = {};
  for (const [key, partition] of Object.entries(state)) {
    if (partition.openedAt || partition.pendingSince || partition.lastActiveAt) {
      kept[key] = partition;
    }
  }
  return kept;
}
