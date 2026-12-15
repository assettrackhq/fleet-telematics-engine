import type { NormalizedMessage, SensorDefinitions } from '../../../ingest/index.js';
import type { IntervalRecord } from '../../context.js';
import type { DriverSpan } from './drivers.js';
import { driverAt } from './drivers.js';
import { GpsHarshFallback, type GpsHarshState } from './gpsHarshState.js';
import {
  hasOpen,
  type PartitionedState,
  partitionsFor,
  prune,
  UNPARTITIONED,
} from './partitions.js';
import type { CalculatorRunner } from './runner.js';
import type { GeofenceShape } from './selectors.js';
import type { EngineStateWrite, IntervalTransition, VehicleMessages } from './types.js';
import { type ZoneMemory, ZoneTracker } from './zoneTracking.js';

/**
 * Everything one vehicle's pass needs, resolved by the engine before the
 * loop so the stepping itself never touches a batch-wide map.
 */
export interface StepVehicleContext {
  entry: VehicleMessages;
  calculators: CalculatorRunner[];
  states: Map<string, PartitionedState>;
  assignments: DriverSpan[] | undefined;
  fleetGeofences: GeofenceShape[];
  definitions: SensorDefinitions | undefined;
  accumulators: Record<string, number> | undefined;
  /** The profile version the calculators ran under, stamped onto point rows. */
  version: number | null;
  gpsLoaded: GpsHarshState | undefined;
  zonesLoaded: ZoneMemory | undefined;
  ttlSeconds: number;
  /**
   * Each state as serialised on the way in, keyed `vehicleId:slug`. Compared
   * against to skip rewriting an unchanged, empty document for every parked
   * vehicle in every webhook — most of what the state would otherwise write.
   */
  asLoaded: Map<string, string>;
  transitions: IntervalTransition[];
  rows: IntervalRecord[];
  stateWrites: EngineStateWrite[];
}

/**
 * One vehicle's messages through its calculators: intervals opened and
 * closed, transitions announced, point rows collected, state queued.
 *
 * The engine keeps the batch concerns — profiles, loading, persisting — and
 * this keeps the per-message walk, so neither file holds both.
 */
export function stepVehicle(ctx: StepVehicleContext): void {
  const { entry, calculators, states } = ctx;
  const openSlugs = new Set(
    calculators.filter((runner) => hasOpen(states.get(runner.slug))).map((c) => c.slug)
  );

  // GPS harsh fallback; its last reading comes from Redis, so a
  // webhook carrying one message per vehicle still has a pair.
  const gps = GpsHarshFallback.for(calculators, ctx.definitions, ctx.gpsLoaded);

  const zones = new ZoneTracker(ctx.fleetGeofences, ctx.zonesLoaded);

  let previous: NormalizedMessage | null = null;
  for (const message of entry.messages) {
    // Once per message, not once per calculator per partition.
    const inside = zones.step(message);

    for (const runner of calculators) {
      const partitioned = states.get(runner.slug) ?? {};

      for (const partition of partitionsFor(runner.partitionBy, partitioned, {
        message,
        geofences: ctx.fleetGeofences,
        definitions: ctx.definitions,
        accumulators: ctx.accumulators,
        inside,
      })) {
        const result = runner.process(message, partitioned[partition] ?? {}, {
          previous,
          geofences: ctx.fleetGeofences,
          open: openSlugs,
          definitions: ctx.definitions,
          accumulators: ctx.accumulators,
          partition: partition === UNPARTITIONED ? null : partition,
          inside,
        });

        partitioned[partition] = result.state;

        if (result.opened && runner.notifiesOnStart) {
          ctx.transitions.push({
            // Deterministic, so a redelivered batch produces the same
            // identity and the pipeline's dedupe recognises it.
            id: `${runner.slug}:start:${entry.vehicleId}:${partition}:${message.timestamp.toISOString()}`,
            vehicleId: entry.vehicleId,
            type: `${runner.slug}:start`,
            timestamp: message.timestamp,
            lat: message.lat,
            lon: message.lon,
            data: {},
          });
        }

        for (const interval of result.closed) {
          ctx.rows.push({
            tenantId: entry.organizationId,
            deviceId: entry.vehicleId,
            driverId: driverAt(ctx.assignments, interval.begin),
            type: interval.slug,
            severity: interval.severity,
            calculatorVersion: interval.calculatorVersion,
            begin: interval.begin,
            end: interval.end,
            partition,
            metrics: interval.metrics,
          });

          if (runner.notifiesOnEnd) {
            ctx.transitions.push({
              id: `${interval.slug}:end:${entry.vehicleId}:${partition}:${interval.begin.toISOString()}`,
              vehicleId: entry.vehicleId,
              type: `${interval.slug}:end`,
              timestamp: interval.end,
              lat: message.lat,
              lon: message.lon,
              data: interval.metrics,
            });
          }
        }
      }

      // The slug is open while any of its partitions is — what the
      // `activity` selector asks, and a vehicle inside two geofences is
      // visiting, singular, as far as another calculator is concerned.
      if (hasOpen(partitioned)) openSlugs.add(runner.slug);
      else openSlugs.delete(runner.slug);

      states.set(runner.slug, prune(partitioned));
    }

    // Point rows: begin and end are the message that saw it.
    for (const row of gps?.step(message) ?? []) {
      ctx.rows.push({
        tenantId: entry.organizationId,
        deviceId: entry.vehicleId,
        driverId: driverAt(ctx.assignments, message.timestamp),
        calculatorVersion: ctx.version,
        ...row,
        metrics: row.metrics,
      });
    }

    previous = message;
  }

  if (gps?.changed) ctx.stateWrites.push(gps.stateWrite(entry.vehicleId, ctx.ttlSeconds));
  if (zones.changed) ctx.stateWrites.push(zones.stateWrite(entry.vehicleId, ctx.ttlSeconds));

  for (const [slug, partitioned] of states) {
    const serialised = JSON.stringify(partitioned);
    // Unchanged and empty: nothing to keep alive, so skip the write
    // entirely. Unchanged but not empty still writes, because the TTL is
    // what stops a live interval expiring mid-shift.
    if (serialised === ctx.asLoaded.get(`${entry.vehicleId}:${slug}`) && serialised === '{}') {
      continue;
    }

    ctx.stateWrites.push({
      calculatorName: `interval:${slug}`,
      deviceKey: entry.vehicleId,
      state: partitioned,
      ttlSeconds: ctx.ttlSeconds,
    });
  }
}
