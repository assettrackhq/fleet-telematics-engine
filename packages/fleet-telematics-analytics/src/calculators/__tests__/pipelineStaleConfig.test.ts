import { describe, expect, it } from 'vitest';
import { type MessageContext, processMessagesBatch } from '../pipeline.js';
import { Series, toMessage } from './fuelSeries.js';

/**
 * The pipeline injects per-vehicle profiles into the trip and eco states, which
 * are persisted between batches. A profile or speed limit removed since the
 * last batch must leave the persisted state, so the calculator falls back to
 * its defaults instead of the old value.
 */
describe('profiles removed since the last batch', () => {
  it('leave neither the trip nor the eco state', () => {
    const [reading] = new Series().steady(100, 1).readings;
    const context: MessageContext = {
      message: toMessage(reading!),
      vehicleId: 'vehicle-1',
      organizationId: 'org-1',
      deviceKey: 'device-1',
      speedLimit: null,
    };
    const stale = new Map<string, Record<string, unknown>>([
      ['trip', { configThresholds: { minTripDurationMs: 1 } }],
      ['eco', { configScoring: { weights: {} }, configSpeedLimit: 50 }],
    ]);

    const { stateUpdates } = processMessagesBatch([context], new Map([['device-1', stale]]));
    const state = (name: string) => stateUpdates.find((u) => u.calculatorName === name)?.state;

    expect(state('trip')).toBeDefined();
    expect(state('trip')).not.toHaveProperty('configThresholds');
    expect(state('eco')).toBeDefined();
    expect(state('eco')).not.toHaveProperty('configScoring');
    expect(state('eco')).not.toHaveProperty('configSpeedLimit');
  });
});
