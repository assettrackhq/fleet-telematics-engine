import type { CounterSnapshot } from './counters.js';
import type { Calculator } from './schema.js';

/** What the engine keeps between messages. Serialisable: it lives in Redis. */
export interface CalculatorState {
  /** When the active condition first held, before `minActiveS` has passed. */
  pendingSince?: string;
  /** When the interval opened. Absent means no interval is open. */
  openedAt?: string;
  /** When the condition last held, for merging a gap shorter than `maxInactiveS`. */
  lastActiveAt?: string;
  /**
   * The last message did not hold the condition, so the time since
   * `lastActiveAt` is quiet even across a silence, until an active one comes.
   */
  inactive?: true;
  /**
   * The counters so far.
   *
   * In the state rather than in the instance because an interval outlives the
   * batch that opened it: ingestion runs in batches and the state between them
   * is in Redis, so a trip opened in one and closed in the next would otherwise
   * come out with every counter zero.
   */
  counters?: CounterSnapshot;
}

export interface ClosedInterval {
  slug: string;
  severity: Calculator['severity'];
  begin: Date;
  end: Date;
  metrics: Record<string, unknown>;
  /** Highest profile revision applied, if the ladder carried one. */
  calculatorVersion: number | null;
}

export interface RunnerResult {
  state: CalculatorState;
  /** Intervals that closed on this message. */
  closed: ClosedInterval[];
  /** True while an interval is open, for the `activity` selector and live views. */
  isOpen: boolean;
  /** An interval opened on this message — what `onStart` fires on. */
  opened: boolean;
}
