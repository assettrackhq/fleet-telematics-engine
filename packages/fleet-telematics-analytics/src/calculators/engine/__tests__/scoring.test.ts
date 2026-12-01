import { describe, expect, it } from 'vitest';
import { CalculatorRunner, selectTier } from '../runner.js';
import { calculatorSchema } from '../schema.js';

/**
 * Driving-score verdicts on closed intervals.
 *
 * A criterion names tiers; the closed interval wears the highest tier its
 * measured value reaches, plus the weight in force — so retuning later never
 * rewrites history, and a figure always says what it was scored with.
 */

import { message, run, SCORING, speedingRunner } from './scoring.fixtures.js';

describe('selectTier', () => {
  const tiers = [...SCORING.tiers];

  it('takes the highest tier the value reaches', () => {
    expect(selectTier(tiers, 0)).toMatchObject({ index: 0, weight: 1, severity: 'LOW' });
    expect(selectTier(tiers, 19.9)).toMatchObject({ index: 0, weight: 1 });
    // Boundaries belong to the higher tier: exactly 20 over is MEDIUM.
    expect(selectTier(tiers, 20)).toMatchObject({ index: 1, weight: 3, severity: 'MEDIUM' });
    expect(selectTier(tiers, 55)).toMatchObject({ index: 2, weight: 6, severity: 'HIGH' });
  });
});

describe('scoring schema', () => {
  it('rejects tiers that do not ascend', () => {
    const parsed = calculatorSchema.safeParse({
      slug: 'x',
      selectors: [{ type: 'expression', expr: '$speed > 1' }],
      scoring: {
        criterion: 'speeding',
        value: { counter: 'maxExcess', unit: 'kmh' },
        tiers: [
          { minValue: 20, weight: 3, severity: 'MEDIUM' },
          { minValue: 20, weight: 6, severity: 'HIGH' },
        ],
      },
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects an empty tier list and negative weights', () => {
    for (const tiers of [[], [{ minValue: 0, weight: -1, severity: 'LOW' }]]) {
      const parsed = calculatorSchema.safeParse({
        slug: 'x',
        selectors: [{ type: 'expression', expr: '$speed > 1' }],
        scoring: { criterion: 'speeding', value: null, tiers },
      });
      expect(parsed.success).toBe(false);
    }
  });
});

describe('scoring at close', () => {
  it('holds the peak excess, ignoring readings below the limit', () => {
    // 100, then 85 (below the 90 limit — closes the first interval and
    // contributes nothing), then 95: two intervals, peaks 10 and 5.
    const { closed } = run(speedingRunner(), [
      message('2026-08-26T10:00:00Z', { speed: 100 }),
      message('2026-08-26T10:00:10Z', { speed: 85 }),
      message('2026-08-26T10:00:20Z', { speed: 95 }),
      message('2026-08-26T10:00:30Z', { speed: 40 }),
    ]);

    expect(closed).toHaveLength(2);
    expect(closed[0].metrics).toMatchObject({ tier: 0, weight: 1, value: 10 });
    expect(closed[1].metrics).toMatchObject({ tier: 0, weight: 1, value: 5 });
  });

  it('wears the tier severity and records tier, weight and value', () => {
    // 100 km/h against a 90 limit: excess 10 → tier 0 (LOW), although the
    // calculator itself is HIGH.
    const { closed } = run(speedingRunner(), [
      message('2026-08-26T10:00:00Z', { speed: 100 }),
      message('2026-08-26T10:00:10Z', { speed: 40 }),
    ]);

    expect(closed).toHaveLength(1);
    expect(closed[0].severity).toBe('LOW');
    expect(closed[0].metrics).toMatchObject({ tier: 0, weight: 1, value: 10 });
  });

  it('climbs tiers with the value', () => {
    const { closed } = run(speedingRunner(), [
      message('2026-08-26T10:00:00Z', { speed: 140 }),
      message('2026-08-26T10:00:10Z', { speed: 40 }),
    ]);

    expect(closed).toHaveLength(1);
    expect(closed[0].severity).toBe('HIGH');
    expect(closed[0].metrics).toMatchObject({ tier: 2, weight: 6, value: 50 });
  });

  it('leaves ordinary intervals alone', () => {
    const calc = new CalculatorRunner(
      calculatorSchema.parse({
        slug: 'trip',
        severity: 'LOW',
        selectors: [{ type: 'expression', expr: '$ignition' }],
        behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 },
        counters: [{ type: 'duration', as: 'duration' }],
      })
    );
    const { closed } = run(calc, [
      message('2026-08-26T10:00:00Z', { ignition: true }),
      message('2026-08-26T10:00:10Z', { ignition: false }),
    ]);

    expect(closed).toHaveLength(1);
    expect(closed[0].severity).toBe('LOW');
    expect(closed[0].metrics).not.toHaveProperty('tier');
    expect(closed[0].metrics).not.toHaveProperty('weight');
  });

  it('closes a point interval from a single message', () => {
    // A harsh event is one message: it opens on it (all-zero behaviour) and
    // closes on the next inactive one, so begin and end coincide.
    const calc = new CalculatorRunner(
      calculatorSchema.parse({
        slug: 'harsh-braking',
        severity: 'MEDIUM',
        selectors: [{ type: 'expression', expr: '$harshEvent == 2' }],
        behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 },
        counters: [
          { type: 'duration', as: 'duration' },
          { type: 'parameter', sensor: 'harshValue', method: 'max', as: 'peakG' },
        ],
        scoring: {
          criterion: 'braking',
          value: { counter: 'peakG', unit: 'g' },
          tiers: [
            { minValue: 0, weight: 3, severity: 'MEDIUM' },
            { minValue: 0.5, weight: 6, severity: 'HIGH' },
          ],
        },
      })
    );
    const { closed } = run(
      calc,
      [
        message('2026-08-26T10:00:00Z', { rawData: { harshEvent: 2, harshValue: 0.7 } }),
        message('2026-08-26T10:00:10Z', { rawData: {} }),
      ].map((m) => ({ ...m }))
    );

    expect(closed).toHaveLength(1);
    expect(closed[0].begin).toEqual(closed[0].end);
    expect(closed[0].severity).toBe('HIGH');
    expect(closed[0].metrics).toMatchObject({ tier: 1, weight: 6, value: 0.7 });
  });
});
