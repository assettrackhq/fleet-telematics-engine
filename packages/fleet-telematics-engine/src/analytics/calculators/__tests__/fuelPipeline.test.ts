import { describe, expect, it } from 'vitest';
import { DEFAULT_FUEL_PROFILE, type FuelProfile } from '../../analysis-config/fuelProfile.js';
import { type MessageContext, processMessagesBatch } from '../pipeline.js';
import { Series, toMessage } from './fuelSeries.js';

/** A siphon through the whole calculator pipeline, the way ingest runs it. */
function run(fuelProfile?: FuelProfile) {
  const readings = new Series().steady(100, 4).ramp(100, 2, 5).steady(90, 6).readings;
  const contexts: MessageContext[] = readings.map((r) => ({
    message: toMessage(r),
    vehicleId: 'vehicle-1',
    organizationId: 'org-1',
    deviceKey: 'device-1',
    ...(fuelProfile ? { fuelProfile } : {}),
  }));
  return processMessagesBatch(contexts, new Map());
}

const drains = (result: ReturnType<typeof run>) =>
  result.events.filter((e) => e.type === 'FUEL_DRAIN');

describe('the fuel module in the pipeline', () => {
  it('runs on the defaults when the unit carries no module', () => {
    expect(drains(run())).toHaveLength(1);
  });

  it('reads the module the context carries', () => {
    expect(drains(run({ ...DEFAULT_FUEL_PROFILE, minDrainLiters: 12 }))).toHaveLength(0);
  });

  it('looks for nothing on a unit whose fuel is off', () => {
    expect(drains(run({ ...DEFAULT_FUEL_PROFILE, enabled: false }))).toHaveLength(0);
  });

  it('never persists the module with the state', () => {
    const { stateUpdates } = run({ ...DEFAULT_FUEL_PROFILE, minDrainLiters: 12 });
    const fuel = stateUpdates.find((u) => u.calculatorName === 'fuel');
    expect(fuel?.state).toBeDefined();
    expect(fuel?.state).not.toHaveProperty('configFuel');
  });
});
