import { toIsoUtc } from '../../../store/index.js';
import type { IntervalRecord, StateWrite } from '../../context.js';
import type { JobContext, Silence } from '../../jobContext.js';
import { calculatorSchema } from './schema.js';
import type { IntervalTransition } from './types.js';

const SLUG = 'connectivity';
// Own key, not `interval:connectivity`: the IntervalEngine reads and writes
// that key as PartitionedState for the `connectivity` calculator, so sharing
// it let the engine's prune wipe the monitor's pending `{ since }` silence.
const STATE_KEY = `interval:${SLUG}-monitor`;

interface ConnectivityState {
  /** When the current silence began: the last message, while none has come since. */
  since?: string;
  /** The newest message already searched for silences. */
  seen?: string;
}

export interface ConnectivityResult {
  opened: number;
  closed: number;
  /**
   * The `:start` of each silence opened and the `:end` of each closed, when the
   * calculator asked, with the ids stepping would give the same interval.
   */
  transitions: IntervalTransition[];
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
    if (vehicles.length === 0) return { opened: 0, closed: 0, transitions: [] };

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

    const watched = [];
    for (const vehicle of vehicles) {
      const definition = (
        profiles.get(vehicle.deviceId)?.config as Record<string, unknown> | undefined
      )?.[SLUG];
      const parsed = calculatorSchema.safeParse({ ...(definition ?? {}), slug: SLUG });
      if (!parsed.success || !parsed.data.isEnabled || !vehicle.ident) continue;

      const position = positions.get(vehicle.ident);
      // `toIsoUtc`, not a `Z` glued on: ClickHouse rows arrive zoned already,
      // and `...000ZZ` is an Invalid Date that skipped every vehicle below.
      const lastSeen = position?.timestamp ? new Date(toIsoUtc(position.timestamp)) : null;

      // A vehicle that has never reported is not "silent" — it was never
      // speaking. Alerting on one would mean alerting on every device the day
      // it is registered and before it is installed.
      if (!lastSeen || Number.isNaN(lastSeen.getTime())) continue;

      const state = states.get(vehicle.deviceId)?.get(STATE_KEY) ?? {};
      const seen = state.seen ?? state.since;
      watched.push({
        vehicle,
        ident: vehicle.ident,
        calculator: parsed.data,
        lastSeen,
        position,
        state,
        seen: seen ? new Date(seen) : null,
      });
    }

    // Every silence that ended since the last run is read off the stored
    // messages, not off two looks at "last seen": the outage ends at the first
    // message after it rather than at whatever came last before this run, and
    // one that began and ended between two runs is found at all.
    const searched = watched.filter((w) => w.seen && w.lastSeen > w.seen);
    const silences = searched.length
      ? await this.ctx.telemetry.silences(
          new Map(searched.map((w) => [w.ident, w.seen as Date])),
          Math.min(...searched.map((w) => w.calculator.behavior.minActiveS))
        )
      : new Map<string, Silence[]>();

    const rows: IntervalRecord[] = [];
    const writes: StateWrite[] = [];
    const transitions: IntervalTransition[] = [];
    let opened = 0;

    for (const { vehicle, ident, calculator, lastSeen, position, state, seen } of watched) {
      const threshold = calculator.behavior.minActiveS;
      const least = Math.max(threshold, calculator.behavior.minDurationS);

      for (const silence of silences.get(ident) ?? []) {
        // A message stored after `lastSeen` was read is left for the next run,
        // which starts searching from `lastSeen`.
        if (!seen || silence.begin < seen || silence.end > lastSeen) continue;
        const seconds = Math.round((silence.end.getTime() - silence.begin.getTime()) / 1000);
        if (seconds < least) continue;
        rows.push({
          tenantId: vehicle.tenantId,
          deviceId: vehicle.deviceId,
          type: SLUG,
          severity: calculator.severity,
          begin: silence.begin,
          end: silence.end,
          metrics: { duration: seconds },
        });
        const begin = silence.begin.toISOString();
        // A silence that began and ended between two runs was never announced
        // open; its start goes out with its end, under the id the run that saw
        // it open would have used, so a host pairing the two finds both.
        if (begin !== state.since && calculator.notifications.onStart !== null) {
          transitions.push({
            id: `${SLUG}:start:${vehicle.deviceId}::${begin}`,
            vehicleId: vehicle.deviceId,
            type: `${SLUG}:start`,
            timestamp: silence.begin,
            data: {},
          });
        }
        // Unpartitioned, so the partition between the colons is empty, as in stepping.
        if (calculator.notifications.onEnd !== null) {
          transitions.push({
            id: `${SLUG}:end:${vehicle.deviceId}::${begin}`,
            vehicleId: vehicle.deviceId,
            type: `${SLUG}:end`,
            timestamp: silence.end,
            data: { duration: seconds },
          });
        }
      }

      const last = lastSeen.toISOString();
      // Opened at `least`, not at the threshold: a silence announced open is
      // then already long enough to be stored, so its end always follows.
      const silent = (now.getTime() - lastSeen.getTime()) / 1000 >= least;
      // Backdated to the last message, not to the moment this timer noticed:
      // the silence began when the device stopped, and a report that says
      // otherwise is off by however long the timer's period is.
      if (silent && state.since !== last) {
        opened += 1;
        if (calculator.notifications.onStart !== null) {
          transitions.push({
            id: `${SLUG}:start:${vehicle.deviceId}::${last}`,
            vehicleId: vehicle.deviceId,
            type: `${SLUG}:start`,
            timestamp: lastSeen,
            lat: position?.lat ?? null,
            lon: position?.lon ?? null,
            data: {},
          });
        }
      }

      const next: ConnectivityState = silent ? { since: last, seen: last } : { seen: last };
      if (next.since !== state.since || next.seen !== state.seen) {
        writes.push({ calculatorName: STATE_KEY, deviceKey: vehicle.deviceId, state: next });
      }
    }

    // Rows before state: dying between the two searches the same messages
    // again, and `intervals.write` skips what it already holds.
    if (rows.length > 0) await this.ctx.intervals.write(rows);
    if (writes.length > 0) await this.ctx.states.setBatch(writes);

    return { opened, closed: rows.length, transitions };
  }
}
