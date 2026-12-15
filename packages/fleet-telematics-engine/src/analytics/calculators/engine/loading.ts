import type { EngineContext } from '../../context.js';
import type { DriverSpan } from './drivers.js';
import { GPS_HARSH_STATE_KEY, type GpsHarshState } from './gpsHarshState.js';
import type { PartitionedState } from './partitions.js';
import type { GeofenceShape } from './selectors.js';
import type { VehicleMessages } from './types.js';
import { ZONE_MEMORY_KEY, type ZoneMemory } from './zoneTracking.js';

/**
 * Batch data loading for one engine pass.
 *
 * Everything here is one query per batch rather than one per vehicle: a
 * webhook carries a few dozen vehicles, and per-vehicle lookups would be a
 * few dozen round trips on every message. Pure reads — the writes stay in
 * the engine, after the states.
 */
export async function loadStates(
  ctx: EngineContext,
  slugs: string[],
  vehicleIds: string[]
): Promise<{
  states: Map<string, Map<string, PartitionedState>>;
  gps: Map<string, GpsHarshState>;
  zones: Map<string, ZoneMemory>;
}> {
  // The GPS fallback's and the geofences' memories ride along in the same read.
  const byDevice = await ctx.states.getBatch<PartitionedState | GpsHarshState | ZoneMemory>(
    [...slugs.map((slug) => `interval:${slug}`), GPS_HARSH_STATE_KEY, ZONE_MEMORY_KEY],
    vehicleIds
  );

  // Keyed by device first, then by calculator — the shape `getBatch`
  // returns and the existing pipeline reads. Reading it the other way round
  // silently found nothing, so every batch started from a clean state and an
  // interval spanning two of them was lost entirely.
  const states = new Map<string, Map<string, PartitionedState>>();
  const gps = new Map<string, GpsHarshState>();
  const zones = new Map<string, ZoneMemory>();
  for (const vehicleId of vehicleIds) {
    const forVehicle = byDevice.get(String(vehicleId));
    const perCalculator = new Map<string, PartitionedState>();
    for (const slug of slugs) {
      perCalculator.set(slug, (forVehicle?.get(`interval:${slug}`) ?? {}) as PartitionedState);
    }
    states.set(vehicleId, perCalculator);
    const remembered = forVehicle?.get(GPS_HARSH_STATE_KEY);
    if (remembered) gps.set(vehicleId, remembered as GpsHarshState);
    const placed = forVehicle?.get(ZONE_MEMORY_KEY);
    if (placed) zones.set(vehicleId, placed as ZoneMemory);
  }
  return { states, gps, zones };
}

/**
 * Who was driving each vehicle, as intervals, for the span of this batch.
 *
 * An interval without a driver is a trip nobody can be held to and an expense
 * nobody can be billed for. One query for the whole batch: a webhook carries a
 * few dozen vehicles and a per-vehicle lookup would be a few dozen round trips
 * on every message.
 */
export async function loadAssignments(
  ctx: EngineContext,
  batch: VehicleMessages[]
): Promise<Map<string, DriverSpan[]>> {
  const timestamps = batch.flatMap((entry) => entry.messages.map((m) => m.timestamp.getTime()));
  if (timestamps.length === 0) return new Map();
  // Overlapping the batch, not contained by it: the assignment that covers a
  // trip almost always began before the messages describing it.
  return ctx.driverSpans(
    batch.map((entry) => entry.vehicleId),
    new Date(Math.min(...timestamps))
  );
}

/** Each organisation's active geofences; a tenant with none is left out. */
export async function loadGeofences(
  ctx: EngineContext,
  batch: VehicleMessages[]
): Promise<Map<string, GeofenceShape[]>> {
  return ctx.geofences([...new Set(batch.map((entry) => entry.organizationId))]);
}
