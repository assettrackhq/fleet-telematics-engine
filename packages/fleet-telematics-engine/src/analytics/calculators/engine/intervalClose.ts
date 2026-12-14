import { CounterAccumulator } from './counters.js';
import type { CalculatorState, ClosedInterval } from './runnerTypes.js';
import type { Calculator, Scoring } from './schema.js';

export function closeInterval(
  calculator: Calculator,
  version: number | null,
  state: CalculatorState,
  end: Date
): ClosedInterval | null {
  if (!state.openedAt) return null;

  const begin = new Date(state.openedAt);
  const metrics = CounterAccumulator.restore(calculator.counters, state.counters).result();

  // Duration is the interval's own length, not the span of the messages that
  // happened to be sampled inside it. A vehicle that reports every five
  // minutes would otherwise make an hour-long stop read as fifty-five.
  for (const counter of calculator.counters) {
    if (counter.type === 'duration') {
      metrics[counter.as] = Math.round((end.getTime() - begin.getTime()) / 1000);
    }
  }

  delete state.openedAt;
  delete state.lastActiveAt;
  delete state.inactive;
  delete state.counters;

  const seconds = (end.getTime() - begin.getTime()) / 1000;
  // Dropped rather than stored: below the threshold it is noise the operator
  // asked not to see, and storing it anyway would make the setting a lie.
  if (seconds < calculator.behavior.minDurationS) return null;

  const { maxDurationS } = calculator.behavior;
  // Discarded, not clamped: past its ceiling this interval is a different
  // thing, and the calculator that owns that thing is recording it in
  // parallel. Storing a truncated one would double-count the same minutes.
  if (maxDurationS !== null && seconds > maxDurationS) return null;

  const { minDistanceKm } = calculator.behavior;
  if (minDistanceKm !== null) {
    const counter = calculator.counters.find((c) => c.type === 'distance');
    const covered = counter ? metrics[counter.as] : undefined;
    // No distance counter means nothing to measure against, so the threshold
    // does not apply — a calculator that never asked for distance should not
    // silently stop producing intervals because somebody set this.
    if (typeof covered === 'number' && covered < minDistanceKm) return null;
  }

  const scored = scoreMetrics(calculator, metrics);

  return {
    slug: calculator.slug,
    severity: scored.severity,
    begin,
    end,
    metrics: scored.metrics,
    calculatorVersion: version,
  };
}

/**
 * The driving-score verdict on a closed interval.
 *
 * A calculator without a `scoring` block passes its metrics through with the
 * calculator's own severity, exactly as before. One with it reads the value
 * counter, takes the highest tier the value reaches, and wears that tier's
 * severity instead — plus records tier, weight and value on the row, so the
 * figure stays reproducible after somebody retunes the weights. A missing or
 * non-numeric value counter reads as zero rather than failing the interval:
 * the counters a criterion needs are declared beside it, and a gap in them
 * is an ingestion problem, not a reason to lose the violation.
 */
function scoreMetrics(
  calculator: Calculator,
  metrics: Record<string, unknown>
): {
  severity: Calculator['severity'];
  metrics: Record<string, unknown>;
} {
  const scoring = calculator.scoring;
  if (!scoring) return { severity: calculator.severity, metrics };

  const raw = scoring.value ? metrics[scoring.value.counter] : undefined;
  const value = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
  const { index: tier, weight, severity } = selectTier(scoring.tiers, value);

  return {
    severity,
    metrics: {
      ...metrics,
      tier,
      weight,
      value,
    },
  };
}

/**
 * Highest tier whose floor the value reaches. Tiers ascend by `minValue`
 * (enforced by the schema), so this is the last matching rung. Shared with
 * the GPS harsh fallback, which scores outside the runner.
 */
export function selectTier(
  tiers: Scoring['tiers'],
  value: number
): { index: number; weight: number; severity: 'LOW' | 'MEDIUM' | 'HIGH' } {
  let index = 0;
  for (let i = 0; i < tiers.length; i++) {
    if (value >= tiers[i].minValue) index = i;
  }
  const { weight, severity } = tiers[index];
  return { index, weight, severity };
}
