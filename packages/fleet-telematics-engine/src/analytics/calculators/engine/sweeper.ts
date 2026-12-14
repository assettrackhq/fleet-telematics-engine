import type { IntervalRecord, StateWrite } from '../../context.js';
import type { JobContext } from '../../jobContext.js';
import { driverAt } from './drivers.js';
import { type PartitionedState, prune } from './partitions.js';
import { CalculatorRunner } from './runner.js';
import { type Calculator, calculatorSchema } from './schema.js';
import type { IntervalTransition } from './types.js';

/** Same TTL the engine writes with: a swept state stays alive like a fed one. */
const STATE_TTL_SECONDS = 36 * 60 * 60;

export interface SweepResult {
  vehiclesChecked: number;
  intervalsWritten: number;
  /** The `:end` of each closed interval whose calculator asked, as the engine announces one. */
  transitions: IntervalTransition[];
}

/**
 * Flushes intervals left open when messages stop.
 *
 * The engine closes intervals on new messages, on `maxActiveS`, or not at all:
 * a decommissioned tracker sends nothing more, so nothing evaluates its state
 * and the 36h Redis TTL deletes it without writing a row. This runs on a timer
 * instead and calls `CalculatorRunner.finish` for states idle past
 * `maxInactiveS` — the same threshold the engine would have applied had one
 * more message arrived. The interval ends at the last active message, not at
 * the moment the sweep noticed, so silence never inflates a duration.
 */
export class IntervalSweeper {
  constructor(private readonly ctx: JobContext) {}

  async sweep(now = new Date()): Promise<SweepResult> {
    const vehicles = await this.ctx.devices.tracked();
    if (vehicles.length === 0) return { vehiclesChecked: 0, intervalsWritten: 0, transitions: [] };

    const ids = vehicles.map((v) => v.deviceId);
    const tenantOf = new Map(vehicles.map((v) => [v.deviceId, v.tenantId]));
    const profiles = await this.ctx.profiles('calculators', ids);

    const runnersByVehicle = new Map<string, CalculatorRunner[]>();
    const slugs = new Set<string>();
    for (const id of ids) {
      const runners = this.runnersFor(profiles.get(id)?.config);
      if (runners.length === 0) continue;
      runnersByVehicle.set(id, runners);
      for (const runner of runners) slugs.add(runner.slug);
    }
    if (runnersByVehicle.size === 0)
      return { vehiclesChecked: ids.length, intervalsWritten: 0, transitions: [] };

    const statesByVehicle = await this.ctx.states.getBatch<PartitionedState>(
      [...slugs].map((slug) => `interval:${slug}`),
      [...runnersByVehicle.keys()]
    );

    const rows: IntervalRecord[] = [];
    const stateWrites: StateWrite[] = [];
    const transitions: IntervalTransition[] = [];

    for (const [vehicleId, runners] of runnersByVehicle) {
      const states = statesByVehicle.get(vehicleId);
      if (!states) continue;

      for (const runner of runners) {
        const partitioned = states.get(`interval:${runner.slug}`);
        if (!partitioned) continue;

        let touched = false;
        for (const [partition, state] of Object.entries(partitioned)) {
          if (!state.openedAt) continue;
          const lastActive = state.lastActiveAt ?? state.openedAt;
          const lastActiveMs = Date.parse(lastActive);
          const openedMs = Date.parse(state.openedAt);
          if (Number.isNaN(lastActiveMs) || Number.isNaN(openedMs)) continue;

          const idleS = (now.getTime() - lastActiveMs) / 1000;
          const openS = (now.getTime() - openedMs) / 1000;
          const { maxInactiveS, maxActiveS } = runner.behavior;
          const stale = idleS > maxInactiveS || (maxActiveS !== null && openS >= maxActiveS);
          if (!stale) continue;

          const interval = runner.finish(state, new Date(lastActiveMs));
          touched = true;
          if (!interval) continue;

          rows.push({
            tenantId: tenantOf.get(vehicleId) ?? '',
            deviceId: vehicleId,
            driverId: null,
            type: interval.slug,
            severity: interval.severity,
            calculatorVersion: interval.calculatorVersion,
            begin: interval.begin,
            end: interval.end,
            partition,
            metrics: interval.metrics,
          });

          // Same id stepping gives the end, so an engine pass that closed it too dedupes.
          if (runner.notifiesOnEnd) {
            transitions.push({
              id: `${interval.slug}:end:${vehicleId}:${partition}:${interval.begin.toISOString()}`,
              vehicleId,
              type: `${interval.slug}:end`,
              timestamp: interval.end,
              data: interval.metrics,
            });
          }
        }

        if (touched) {
          stateWrites.push({
            calculatorName: `interval:${runner.slug}`,
            deviceKey: vehicleId,
            state: prune(partitioned),
            ttlSeconds: STATE_TTL_SECONDS,
          });
        }
      }
    }

    if (rows.length > 0) {
      const earliest = new Date(Math.min(...rows.map((row) => row.begin.getTime())));
      const assignments = await this.ctx.driverSpans(
        [...new Set(rows.map((row) => row.deviceId))],
        earliest
      );
      for (const row of rows) {
        row.driverId = driverAt(assignments.get(row.deviceId), row.begin);
      }
    }

    // Rows before state, as in the engine: dying between the two leaves an
    // open state the next sweep closes again, and the second write is skipped.
    if (rows.length > 0) {
      await this.ctx.intervals.write(rows);
    }
    if (stateWrites.length > 0) {
      await this.ctx.states.setBatch(stateWrites);
    }

    return { vehiclesChecked: ids.length, intervalsWritten: rows.length, transitions };
  }

  private runnersFor(profile: unknown): CalculatorRunner[] {
    const calculators: Calculator[] = [];
    for (const [slug, definition] of Object.entries((profile ?? {}) as Record<string, unknown>)) {
      const parsed = calculatorSchema.safeParse({ slug, ...(definition as object) });
      if (!parsed.success || !parsed.data.isEnabled) continue;
      calculators.push(parsed.data);
    }
    return calculators.map((calculator) => new CalculatorRunner(calculator));
  }
}
