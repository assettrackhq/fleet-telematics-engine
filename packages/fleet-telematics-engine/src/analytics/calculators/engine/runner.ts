import type { NormalizedMessage, SensorDefinitions } from '../../../ingest/index.js';
import { CounterAccumulator } from './counters.js';
import { closeInterval, selectTier } from './intervalClose.js';
import type { CalculatorState, ClosedInterval, RunnerResult } from './runnerTypes.js';
import type { Calculator } from './schema.js';
import { CompiledSelectors, type GeofenceShape } from './selectors.js';

export type { CalculatorState, ClosedInterval, RunnerResult };
export { selectTier };

/**
 * One calculator, over one vehicle's messages.
 *
 * The behaviour params are the whole of it, and each exists because the naive
 * version is wrong in a specific way:
 *
 * - `minActiveS` — one GPS sample over the limit is a spike, not speeding.
 * - `maxInactiveS` — a stop at a traffic light is not the end of a trip.
 * - `minDurationS` — a five-second interval is noise somebody has to scroll past.
 * - `maxActiveS` — a sensor stuck on leaves an interval open for ever, and an
 *   interval that never closes never becomes a row anyone can read.
 *
 * The whole of the runner's memory is in `CalculatorState`, which is JSON in
 * Redis. Nothing survives in the instance between calls, because nothing can:
 * a fleet's messages arrive in batches and an interval routinely spans several.
 */
export class CalculatorRunner {
  private readonly selectors: CompiledSelectors;

  constructor(
    private readonly calculator: Calculator,
    private readonly version: number | null = null
  ) {
    this.selectors = new CompiledSelectors(calculator.selectors);
  }

  get slug(): string {
    return this.calculator.slug;
  }

  /** The scoring block, if this calculator is a driving-score criterion. */
  get scoring(): Calculator['scoring'] {
    return this.calculator.scoring;
  }

  get partitionBy() {
    return this.calculator.partitionBy;
  }

  /** Whether this calculator asked to be told. Absent means silence. */
  get notifiesOnStart(): boolean {
    return this.calculator.notifications.onStart !== null;
  }

  get notifiesOnEnd(): boolean {
    return this.calculator.notifications.onEnd !== null;
  }

  /** The staleness thresholds the sweeper flushes against. */
  get behavior() {
    return this.calculator.behavior;
  }

  process(
    message: NormalizedMessage,
    state: CalculatorState,
    context: {
      previous?: NormalizedMessage | null;
      geofences: GeofenceShape[];
      open: Set<string>;
      definitions?: SensorDefinitions;
      accumulators?: Record<string, number>;
      partition?: string | null;
      inside?: string[];
    }
  ): RunnerResult {
    const { behavior } = this.calculator;
    const now = message.timestamp;
    const active = this.selectors.isActive({
      message,
      previous: context.previous,
      geofences: context.geofences,
      definitions: context.definitions,
      accumulators: context.accumulators,
      partition: context.partition,
      inside: context.inside,
      openCalculators: context.open,
    });

    const next: CalculatorState = { ...state };
    const closed: ClosedInterval[] = [];
    let opened = false;

    // How long the condition has not held. Only meaningful after an inactive
    // message: a run of active messages with a silence between them is one
    // run, because the last thing the vehicle said was that the condition
    // held. After an inactive one the vehicle said it did not, and that holds
    // until it says otherwise, so a gap that follows counts as quiet. Without
    // this an ignition-off fix followed by silence and a new drive merged two
    // trips into one, the silence scored as a straight chord.
    const quietFor =
      next.lastActiveAt && (next.openedAt || next.pendingSince)
        ? (now.getTime() - Date.parse(next.lastActiveAt)) / 1000
        : 0;
    const lapsed = quietFor > behavior.maxInactiveS && (!active || next.inactive === true);

    if (lapsed) {
      if (next.openedAt && next.lastActiveAt) {
        const interval = this.close(next, new Date(next.lastActiveAt));
        if (interval) closed.push(interval);
      }
      // A pending run that went quiet for longer than an open interval may is
      // abandoned, and so is what it accumulated: those messages belong to an
      // interval that never opened.
      if (next.pendingSince) {
        delete next.pendingSince;
        delete next.counters;
      }
    }

    if (active) {
      next.lastActiveAt = now.toISOString();
      delete next.inactive;

      if (!next.openedAt) {
        next.pendingSince ??= now.toISOString();
        const heldFor = (now.getTime() - Date.parse(next.pendingSince)) / 1000;

        if (heldFor >= behavior.minActiveS) {
          // Opens at the moment the condition began, not at the moment the
          // debounce expired: a trip that started at 09:00 did not start at
          // 09:01 because the engine waited a minute to be sure.
          next.openedAt = next.pendingSince;
          delete next.pendingSince;
          opened = true;
        }
      }
    } else if (next.openedAt || next.pendingSince) {
      // A dip shorter than `maxInactiveS` is tolerated while pending as it is
      // while open: one slow fix at a junction must not move a trip's start
      // past it and lose the distance and odometer reading before it.
      next.inactive = true;
    } else {
      delete next.inactive;
    }

    // Accumulated from the moment the condition first held, not from the moment
    // the interval opened. Those are different instants whenever `minActiveS`
    // is set, and the smoke test found the gap: a ten-minute trip reported nine
    // minutes of duration and lost its first segment of distance, because the
    // interval was backdated to the start and the counters were not.
    if (active && (next.openedAt || next.pendingSince)) {
      const accumulator = CounterAccumulator.restore(this.calculator.counters, next.counters);
      accumulator.add(message);
      next.counters = accumulator.snapshot();
    }

    if (next.openedAt) {
      const openFor = (now.getTime() - Date.parse(next.openedAt)) / 1000;
      if (behavior.maxActiveS !== null && openFor >= behavior.maxActiveS) {
        const interval = this.close(next, now);
        if (interval) closed.push(interval);
      }
    }

    return { state: next, closed, isOpen: Boolean(next.openedAt), opened };
  }

  /**
   * Closes whatever is open — the interval sweeper calls this for states idle
   * past `maxInactiveS`, so an interval still open when messages stop (a
   * decommissioned tracker, a removed SIM) becomes a row instead of vanishing
   * with the Redis TTL. Mutates `state` in place: `close` clears the open
   * interval there, and the caller persists it back to Redis.
   */
  finish(state: CalculatorState, at: Date): ClosedInterval | null {
    return this.close(state, at);
  }

  private close(state: CalculatorState, end: Date): ClosedInterval | null {
    return closeInterval(this.calculator, this.version, state, end);
  }
}
