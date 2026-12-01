import { describe, expect, it } from 'vitest';
import { DEFAULT_FUEL_PROFILE } from '../../analysis-config/fuelProfile.js';
import { FuelCalculator } from '../FuelCalculator.js';
import { LegacyFuelCalculator } from './fixtures/legacyFuelCalculator.js';
import { comparable, mixedSeries, runFuel, toMessage } from './fuelSeries.js';

/**
 * Production ingests every ten seconds per vehicle, and the fuel module must
 * not move a single fill or drain on a unit nobody has configured (#114). The
 * same long, mixed series goes through the calculator as it was, with its
 * constants, and through today's calculator on the default settings — given
 * explicitly and left out — and the events must be identical.
 */
describe('FuelCalculator on the default fuel module', () => {
  for (const seed of [1, 7, 42, 2026, 9001]) {
    it(`detects exactly what the constants did (seed ${seed})`, () => {
      const series = mixedSeries(seed, 400);
      const legacy = comparable(runFuel(new LegacyFuelCalculator(), series));

      // The series has to exercise both detectors, or equality proves nothing.
      expect(legacy.some((e) => e.type === 'FUEL_FILL')).toBe(true);
      expect(legacy.some((e) => e.type === 'FUEL_DRAIN')).toBe(true);

      expect(comparable(runFuel(new FuelCalculator(), series, DEFAULT_FUEL_PROFILE))).toEqual(
        legacy
      );
      expect(comparable(runFuel(new FuelCalculator(), series))).toEqual(legacy);
    });
  }

  it('never writes the profile into the state Redis keeps', () => {
    const calculator = new FuelCalculator();
    const state = { ...calculator.getInitialState(), configFuel: DEFAULT_FUEL_PROFILE };
    const result = calculator.process(toMessage({ at: 0, fuel: 120 }), 'vehicle-1', state);
    expect(result.newState).not.toHaveProperty('configFuel');
  });
});
