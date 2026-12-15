import type { AccumulatorReadings, EngineContext, IntervalRecord } from '../../context.js';
import { loadAssignments, loadGeofences, loadStates } from './loading.js';
import type { PartitionedState } from './partitions.js';
import type { CalculatorRunner } from './runner.js';
import { runnersFor } from './runners.js';
import { stepVehicle } from './stepping.js';
import type {
  EngineResult,
  EngineStateWrite,
  IntervalTransition,
  VehicleMessages,
} from './types.js';

/** Long enough for a shift, short enough that a dead device forgets. */
const STATE_TTL_SECONDS = 36 * 60 * 60;

/**
 * Runs every fleet's calculators over a batch of messages and stores what
 * closed.
 *
 * Sits beside the existing calculators rather than replacing them: they still
 * write `Event` rows, which trips, fuel, scoring and the whole product read.
 * What this adds is the interval half — the same telemetry, described as spans
 * a person can annotate and a report can group.
 *
 * The only writer of activities: converting events with an end timestamp into
 * intervals as well would make every journey exist twice. Every slug such a
 * conversion could produce is a calculator here, including the geofence visits.
 *
 * The thresholds in `builtins.ts` are the ones the old calculators use, down to
 * the ten-minute stop that ends a trip. That is not a coincidence to preserve
 * casually: the two describing the same journey differently is a report that
 * changes when nothing about the vehicle did.
 */
export class IntervalEngine {
  private readonly runners = new Map<string, CalculatorRunner[]>();

  constructor(private readonly ctx: EngineContext) {}

  /**
   * @param accumulators Running totals as of this batch, already folded and
   * stored by the caller. Not computed here on purpose: an odometer must not
   * stop because somebody's calculator document is malformed, and everything
   * below this line runs inside the caller's "one fleet must not break
   * another" catch.
   */
  async process(
    batch: VehicleMessages[],
    accumulators: AccumulatorReadings = new Map()
  ): Promise<EngineResult> {
    const transitions: IntervalTransition[] = [];
    if (batch.length === 0) return { intervalsWritten: 0, transitions };

    const deviceIds = batch.map((entry) => entry.vehicleId);
    const profiles = await this.ctx.profiles('calculators', deviceIds);

    const [geofences, assignments, definitions] = await Promise.all([
      loadGeofences(this.ctx, batch),
      loadAssignments(this.ctx, batch),
      this.ctx.sensorDefinitions(deviceIds),
    ]);
    const rows: IntervalRecord[] = [];
    const stateWrites: EngineStateWrite[] = [];

    // Resolved before the loop, so the states below can be fetched in one call
    // rather than one per vehicle.
    const runnersByVehicle = new Map<string, CalculatorRunner[]>();
    const versionsByVehicle = new Map<string, number | null>();
    const slugs = new Set<string>();
    for (const entry of batch) {
      const profile = profiles.get(entry.vehicleId);
      const calculators = runnersFor(
        this.runners,
        this.ctx.log,
        entry.vehicleId,
        profile?.config,
        profile?.maxVersion ?? null
      );
      if (calculators.length === 0) continue;
      runnersByVehicle.set(entry.vehicleId, calculators);
      versionsByVehicle.set(entry.vehicleId, profile?.maxVersion ?? null);
      for (const runner of calculators) slugs.add(runner.slug);
    }

    const {
      states: statesByVehicle,
      gps: gpsByVehicle,
      zones: zonesByVehicle,
    } = await loadStates(this.ctx, [...slugs], [...runnersByVehicle.keys()]);

    // What each state looked like on the way in. A vehicle parked overnight
    // still arrives in every webhook, and rewriting an unchanged document for
    // each of its calculators is most of what this would otherwise send to Redis.
    const asLoaded = new Map<string, string>();
    for (const [vehicleId, perCalculator] of statesByVehicle) {
      for (const [slug, state] of perCalculator) {
        asLoaded.set(`${vehicleId}:${slug}`, JSON.stringify(state));
      }
    }

    for (const entry of batch) {
      const calculators = runnersByVehicle.get(entry.vehicleId);
      if (!calculators) continue;

      // The per-message walk itself lives in `stepping.ts`.
      stepVehicle({
        entry,
        calculators,
        states: statesByVehicle.get(entry.vehicleId) ?? new Map<string, PartitionedState>(),
        assignments: assignments.get(entry.vehicleId),
        fleetGeofences: geofences.get(entry.organizationId) ?? [],
        definitions: definitions.get(entry.vehicleId),
        accumulators: accumulators.get(entry.vehicleId),
        version: versionsByVehicle.get(entry.vehicleId) ?? null,
        gpsLoaded: gpsByVehicle.get(entry.vehicleId),
        zonesLoaded: zonesByVehicle.get(entry.vehicleId),
        ttlSeconds: STATE_TTL_SECONDS,
        asLoaded,
        transitions,
        rows,
        stateWrites,
      });
    }

    // Rows before state. If the process dies between the two, the state still
    // says open and the next run closes the same interval again, which
    // `intervals.write` skips on (device, type, partition, begin). The other
    // order loses the row for good: the state already says closed, so nothing
    // ever closes it again.
    if (rows.length > 0) {
      await this.ctx.intervals.write(rows);
    }

    if (stateWrites.length > 0) {
      await this.ctx.states.setBatch(stateWrites);
    }

    return { intervalsWritten: rows.length, transitions };
  }
}
