import { describe, expect, it } from 'vitest';
import { DEFAULT_TRIP_PROFILE, effectiveTripProfile } from '../../analysis-config/tripProfile.js';
import { TripCalculator } from '../TripCalculator.js';
import { LegacyTripCalculator } from './fixtures/legacyTripCalculator.js';
import { comparable, mixedTripSeries, runTrips } from './tripSeries.js';

/**
 * Trip detection per unit (#115) must not move a single trip on a unit nobody
 * has configured. The same long, mixed series goes through the calculator as
 * it was and through today's on the default settings — left out, given
 * explicitly, and as an old stored profile without the new fields — for a
 * truck that reports ignition and a trailer that does not. The trips must be
 * identical, down to every figure on every event.
 */
describe('TripCalculator on the default trip settings', () => {
  const { detection, maxGapMs, maxValidSpeedKmh, ignitionSensor, privateSensor, ...before } =
    DEFAULT_TRIP_PROFILE;
  void [detection, maxGapMs, maxValidSpeedKmh, ignitionSensor, privateSensor];

  for (const unit of ['truck', 'trailer'] as const) {
    for (const seed of [1, 7, 42, 2026, 9001]) {
      it(`cuts the ${unit}'s trips exactly as before (seed ${seed})`, () => {
        const series = mixedTripSeries(seed, 160, { ignition: unit === 'truck' });
        const legacy = comparable(runTrips(new LegacyTripCalculator(), series));

        // The series has to produce trips, or equality proves nothing.
        expect(legacy.filter((e) => e.type === 'TRIP_END').length).toBeGreaterThan(3);

        expect(comparable(runTrips(new TripCalculator(), series))).toEqual(legacy);
        expect(
          comparable(runTrips(new TripCalculator(), series, { ...DEFAULT_TRIP_PROFILE }))
        ).toEqual(legacy);
        expect(comparable(runTrips(new TripCalculator(), series, { ...before }))).toEqual(legacy);
      });
    }
  }

  it("cuts a trailer's trips the same on its effective profile, which has no ignition", () => {
    const series = mixedTripSeries(77, 160, { ignition: false });
    const legacy = comparable(runTrips(new LegacyTripCalculator(), series));
    const trailer = effectiveTripProfile(DEFAULT_TRIP_PROFILE, 'UNPOWERED');
    expect(trailer.detection).toEqual(['speed']);
    expect(comparable(runTrips(new TripCalculator(), series, { ...trailer }))).toEqual(legacy);
  });

  it('never writes the private-use reading into the state Redis keeps', () => {
    const calculator = new TripCalculator();
    const [message] = mixedTripSeries(3, 1, { ignition: true });
    const state = { ...calculator.getInitialState(), tripPrivateUse: true };
    expect(calculator.process(message, 'vehicle-1', state).newState).not.toHaveProperty(
      'tripPrivateUse'
    );
  });
});
