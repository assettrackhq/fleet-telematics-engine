import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { detectGpsHarsh, hasHarshSensor, scoreGpsHarsh } from '../gpsHarsh.js';
import { type GpsHarshState, stepGpsHarsh } from '../gpsHarshState.js';

/**
 * GPS harsh fallback: vehicles whose tracker reports no `harshEvent`
 * sensor get their harsh manoeuvres from GPS deltas, under the same slugs.
 *
 * Thresholds are the p99+ measurements from HarshEventCalculator's comment,
 * not passenger-car defaults: at a 5–10 s sampling rate a hard launch
 * averages out, so 2.5 m/s² would never fire and 1.8 for braking is already
 * past almost everything these trucks do.
 */

function message(at: string, overrides: Partial<NormalizedMessage> = {}): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date(at),
    lat: 59.33,
    lon: 18.06,
    altitude: 0,
    speed: 0,
    course: 0,
    satellites: 8,
    hdop: 1,
    positionValid: true,
    ignition: true,
    movement: null,
    gsmSignal: 20,
    batteryVoltage: 4,
    externalVoltage: 13,
    fuelLevel: 50,
    mileage: 1000,
    rawData: {},
    ...overrides,
  };
}

const at = (base: string, secondsLater: number) =>
  new Date(new Date(base).getTime() + secondsLater * 1000).toISOString();

describe('detectGpsHarsh', () => {
  it('catches hard braking the GPS averaging would otherwise hide', () => {
    // 60 → 25 km/h in 5 s: 1.94 m/s² average — below the old 3.0 default,
    // above the 1.8 fallback line.
    const [detection] = detectGpsHarsh(
      message('2026-08-26T10:00:00Z', { speed: 60 }),
      message('2026-08-26T10:00:05Z', { speed: 25 })
    );

    expect(detection.slug).toBe('harsh-braking');
    // 1.94 m/s² in g, the unit the tiers are written in.
    expect(detection.valueG).toBeCloseTo(1.94 / 9.81, 2);
  });

  it('ignores gentle driving and standstill', () => {
    expect(
      detectGpsHarsh(
        message('2026-08-26T10:00:00Z', { speed: 50 }),
        message('2026-08-26T10:00:05Z', { speed: 48 })
      )
    ).toHaveLength(0);
    expect(
      detectGpsHarsh(
        message('2026-08-26T10:00:00Z', { speed: 0 }),
        message('2026-08-26T10:00:05Z', { speed: 0 })
      )
    ).toHaveLength(0);
  });

  it('needs two close readings, not one message or a reunion after an hour', () => {
    const one = message('2026-08-26T10:00:00Z', { speed: 60 });
    // Same timestamp twice is not a pair.
    expect(detectGpsHarsh(one, { ...one })).toHaveLength(0);
    // A 5-minute gap says nothing about any instant inside it.
    expect(
      detectGpsHarsh(one, message(at('2026-08-26T10:00:00Z', 300), { speed: 0 }))
    ).toHaveLength(0);
  });

  it('catches a sharp turn from heading change', () => {
    // 90° in 5 s at 50 km/h ≈ 4.4 m/s² lateral — over the 2.0 line.
    const found = detectGpsHarsh(
      message('2026-08-26T10:00:00Z', { speed: 50, course: 0 }),
      message('2026-08-26T10:00:05Z', { speed: 50, course: 90 })
    );
    expect(found.map((d) => d.slug)).toContain('harsh-cornering');
  });
});

describe('hasHarshSensor', () => {
  it('stands down for a vehicle with the sensor defined, reading or not', () => {
    // Green Driving sends the parameter only on the message that saw the
    // manoeuvre; the vehicle still belongs to the device path in between.
    expect(
      hasHarshSensor({
        harshEvent: { type: 'measurement', sources: ['io_253'], scale: 1, offset: 0 },
      })
    ).toBe(true);
  });

  it('fills in for a vehicle without one', () => {
    expect(hasHarshSensor({})).toBe(false);
    expect(hasHarshSensor(undefined)).toBe(false);
  });
});

describe('stepGpsHarsh', () => {
  /** One message per batch, the state through JSON the way Redis carries it. */
  function acrossBatches(messages: NormalizedMessage[]) {
    let state: GpsHarshState = {};
    const found = [];
    for (const m of messages) {
      const step = stepGpsHarsh(JSON.parse(JSON.stringify(state)), m);
      state = step.state;
      found.push(...step.detections);
    }
    return found;
  }

  it('pairs single-message batches through the carried state', () => {
    const found = acrossBatches([
      message('2026-08-26T10:00:00Z', { speed: 60 }),
      message('2026-08-26T10:00:05Z', { speed: 25 }),
    ]);
    expect(found.map((d) => d.slug)).toEqual(['harsh-braking']);
  });

  it('counts a seven-second brake at 1 Hz once', () => {
    // 90 → 20 km/h, 10 km/h a second: 2.78 m/s² on every pair, all past 1.8.
    const base = '2026-08-26T10:00:00Z';
    const brake = Array.from({ length: 8 }, (_, i) => message(at(base, i), { speed: 90 - 10 * i }));
    expect(acrossBatches(brake).map((d) => d.slug)).toEqual(['harsh-braking']);
  });

  it('fires again once the criterion has been quiet for the cooldown', () => {
    const base = '2026-08-26T10:00:00Z';
    const found = acrossBatches([
      message(at(base, 0), { speed: 60 }),
      message(at(base, 5), { speed: 25 }),
      message(at(base, 10), { speed: 60 }),
      message(at(base, 15), { speed: 25 }),
    ]);
    expect(found.filter((d) => d.slug === 'harsh-braking')).toHaveLength(2);
  });

  it('keeps its memory through a reading without speed and ignores a replay', () => {
    const first = stepGpsHarsh({}, message('2026-08-26T10:00:00Z', { speed: 60 }));
    const blank = stepGpsHarsh(first.state, message('2026-08-26T10:00:02Z', { speed: null }));
    expect(blank.state).toBe(first.state);
    const replay = stepGpsHarsh(first.state, message('2026-08-26T09:59:55Z', { speed: 0 }));
    expect(replay).toEqual({ state: first.state, detections: [] });
  });
});

describe('scoreGpsHarsh', () => {
  it('scores against the criterion tiers, not the old calculator defaults', () => {
    const scoring = BUILTIN_CALCULATORS['harsh-braking'].scoring;
    expect(scoring).not.toBeNull();
    // 0.17 g over a 0.5 tier: the top rung.
    const scored = scoreGpsHarsh({ slug: 'harsh-braking', valueG: 0.6, speedKmh: 40 }, scoring!);
    expect(scored).toMatchObject({ tier: 1, weight: 6, severity: 'HIGH' });
  });
});
