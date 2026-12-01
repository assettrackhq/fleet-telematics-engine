import type { NormalizedMessage } from '../../../ingest/index.js';
import type { Event } from '../../types/index.js';
import type { BaseCalculator } from '../BaseCalculator.js';

/** Runs a series through a trip calculator, the profile on the state when given. */
export function runTrips(
  calculator: BaseCalculator,
  messages: NormalizedMessage[],
  profile?: Record<string, unknown>,
  perMessage?: (i: number) => Record<string, unknown>
): Event[] {
  let state: Record<string, unknown> = calculator.getInitialState();
  const events: Event[] = [];
  messages.forEach((message, i) => {
    // As the pipeline does: rehydrated from what Redis kept, profile put back on.
    const input = {
      ...calculator.rehydrateState(JSON.parse(JSON.stringify(state))),
      ...(profile ? { configThresholds: profile } : {}),
      ...(perMessage ? perMessage(i) : {}),
    };
    const result = calculator.process(message, 'vehicle-1', input);
    state = result.newState;
    events.push(...result.events);
  });
  return events;
}
