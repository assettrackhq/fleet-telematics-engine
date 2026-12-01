import { toIsoUtc } from '../../../store/index.js';
import type { IntervalRecord, StateWrite } from '../../context.js';
import type { JobContext } from '../../jobContext.js';
import { calculatorSchema } from './schema.js';

const SLUG = 'connectivity';
// Own key, not `interval:connectivity`: the IntervalEngine reads and writes
// that key as PartitionedState for the `connectivity` calculator, so sharing
// it let the engine's prune wipe the monitor's pending `{ since }` silence.
const STATE_KEY = `interval:${SLUG}-monitor`;

interface ConnectivityState {
  /** When the silence began — the last message we saw. */
  since?: string;
}

export interface ConnectivityResult {
  opened: number;
  closed: number;
}

/**
 * The one calculator that fires on nothing happening.
 *
 * Every other selector is evaluated against a message; silence has none, so
 * there is nothing for the engine to react to. This runs on a timer instead,
 * asks which vehicles have stopped reporting, and opens an interval for each.
 *
 * Deliberately not a selector type. "No data for fifteen minutes" written as an
 * expression would be a condition the engine could never evaluate, and offering
 * it in a composer would be offering a rule that silently never fires.
 *
 * Resolved through the ladder like everything else, so a fleet whose trackers
 * report hourly sets its own threshold rather than being told every vehicle is
 * offline.
 */
export class ConnectivityMonitor {
  constructor(private readonly ctx: JobContext) {}

  async run(now = new Date()): Promise<ConnectivityResult> {
    const vehicles = await this.ctx.devices.tracked();
    if (vehicles.length === 0) return { opened: 0, closed: 0 };

    const profiles = await this.ctx.profiles(
      'calculators',
      vehicles.map((v) => v.deviceId)
    );

    const positions = await this.ctx.telemetry.latestPositions(
      vehicles.map((v) => v.ident).filter((ident): ident is string => Boolean(ident))
    );

    // Keyed by device, then by calculator.
    const states = await this.ctx.states.getBatch<ConnectivityState>(
      [STATE_KEY],
      vehicles.map((v) => v.deviceId)
    );

    const rows: IntervalRecord[] = [];
    const writes: StateWrite[] = [];
    let opened = 0;

    for (const vehicle of vehicles) {
      const definition = (
        profiles.get(vehicle.deviceId)?.config as Record<string, unknown> | undefined
      )?.[SLUG];
      const parsed = calculatorSchema.safeParse({ ...(definition ?? {}), slug: SLUG });
      if (!parsed.success || !parsed.data.isEnabled) continue;

      const threshold = parsed.data.behavior.minActiveS;
      const position = vehicle.ident ? positions.get(vehicle.ident) : undefined;
      // `toIsoUtc`, not a `Z` glued on: ClickHouse rows arrive zoned already,
      // and `...000ZZ` is an Invalid Date that skipped every vehicle below.
      const lastSeen = position?.timestamp ? new Date(toIsoUtc(position.timestamp)) : null;

      // A vehicle that has never reported is not "silent" — it was never
      // speaking. Alerting on one would mean alerting on every device the day
      // it is registered and before it is installed.
      if (!lastSeen || Number.isNaN(lastSeen.getTime())) continue;

      const silentFor = (now.getTime() - lastSeen.getTime()) / 1000;
      const state = states.get(vehicle.deviceId)?.get(STATE_KEY) ?? {};

      if (silentFor >= threshold) {
        if (!state.since) {
          // Backdated to the last message, not to the moment this timer noticed:
          // the silence began when the device stopped, and a report that says
          // otherwise is off by however long the timer's period is.
          writes.push({
            calculatorName: STATE_KEY,
            deviceKey: vehicle.deviceId,
            state: { since: lastSeen.toISOString() },
          });
          opened += 1;
        }
      } else if (state.since) {
        const begin = new Date(state.since);
        const seconds = Math.round((lastSeen.getTime() - begin.getTime()) / 1000);
        if (seconds >= parsed.data.behavior.minDurationS) {
          rows.push({
            tenantId: vehicle.tenantId,
            deviceId: vehicle.deviceId,
            type: SLUG,
            severity: parsed.data.severity,
            begin,
            end: lastSeen,
            metrics: { duration: seconds },
          });
        }
        writes.push({ calculatorName: STATE_KEY, deviceKey: vehicle.deviceId, state: {} });
      }
    }

    if (writes.length > 0) await this.ctx.states.setBatch(writes);
    if (rows.length > 0) {
      await this.ctx.intervals.write(rows);
    }

    return { opened, closed: rows.length };
  }
}
