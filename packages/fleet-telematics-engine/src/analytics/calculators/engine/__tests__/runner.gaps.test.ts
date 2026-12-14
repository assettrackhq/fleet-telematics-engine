import { describe, expect, it } from 'vitest';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { CalculatorRunner } from '../runner.js';
import { calculatorSchema } from '../schema.js';
import { message, run } from './runner.fixtures.js';

/**
 * A unit reports a sample, then nothing for a while. What it said last holds
 * until it says something else: silence after an inactive report is quiet
 * time, silence between two active reports is not.
 */

const BASE = Date.parse('2026-03-01T10:00:00.000Z');
const iso = (seconds: number) => new Date(BASE + seconds * 1000).toISOString();
const latFor = (metres: number) => 59.33 + metres / 111_320;
const STEP_METRES = (50 / 3.6) * 10;
/** The cap in counters.ts, which a route never exceeds. */
const ROUTE_CAP = 10_000;

function trip(behavior: Record<string, unknown> = {}) {
  return new CalculatorRunner(
    calculatorSchema.parse({
      slug: 'trip',
      severity: 'LOW',
      selectors: [{ type: 'expression', expr: '$ignition && $speed > 3' }],
      behavior: {
        minActiveS: 60,
        maxActiveS: null,
        maxInactiveS: 120,
        minDurationS: 120,
        maxDurationS: null,
        minDistanceKm: 0.3,
        ...behavior,
      },
      counters: [
        { type: 'duration', as: 'duration' },
        { type: 'distance', as: 'distance' },
        { type: 'route', as: 'route' },
        { type: 'parameter', sensor: 'mileage', method: 'first', as: 'odometerStart' },
      ],
    })
  );
}

function drive(from: number, to: number, startMetres: number, every = 10) {
  const out = [];
  let metres = startMetres;
  for (let t = from; t <= to; t += every) {
    out.push(message(iso(t), { speed: 50, lat: latFor(metres), mileage: 1000 + metres / 1000 }));
    metres += (50 / 3.6) * every;
  }
  return out;
}

function decode(encoded: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let index = 0;
  const coords = [0, 0];
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      coords[axis] += result & 1 ? ~(result >> 1) : result >> 1;
    }
    points.push([coords[0] / 1e5, coords[1] / 1e5]);
  }
  return points;
}

describe('quiet time after an inactive report', () => {
  it('splits two drives around an ignition-off report and a silence', () => {
    const first = drive(0, 300, 0);
    const off = message(iso(310), { speed: 0, ignition: false, lat: first.at(-1)?.lat });
    const second = drive(910, 1210, 50_000);

    const { closed } = run(trip(), [...first, off, ...second]);

    expect(closed.map((i) => [i.begin.toISOString(), i.end.toISOString()])).toEqual([
      [iso(0), iso(300)],
    ]);
    expect(closed[0].metrics.distance).toBeCloseTo((30 * STEP_METRES) / 1000, 2);
  });

  it('keeps one interval across a reporting gap between active reports', () => {
    const calc = trip({ minActiveS: 10, maxInactiveS: 5, minDurationS: 0, minDistanceKm: null });
    const { closed, state } = run(calc, [...drive(0, 300, 0), ...drive(600, 900, 10_000, 30)]);

    expect(closed).toHaveLength(0);
    expect(state.openedAt).toBe(iso(0));
  });

  it('tolerates a short dip before the interval opens', () => {
    const fixes = drive(0, 600, 0);
    fixes[3] = { ...fixes[3], speed: 2 };
    const stop = message(iso(900), { speed: 0, lat: fixes.at(-1)?.lat });

    const { closed } = run(trip(), [...fixes, stop]);

    expect(closed).toHaveLength(1);
    expect(closed[0].begin.toISOString()).toBe(iso(0));
    expect(closed[0].metrics.odometerStart).toBe(1000);
  });

  it('starts over when a dip before the interval opens outlasts maxInactiveS', () => {
    const still = [];
    for (let t = 40; t <= 200; t += 10) still.push(message(iso(t), { speed: 0 }));

    const { closed } = run(trip(), [
      ...drive(0, 30, 0),
      ...still,
      ...drive(210, 600, 500),
      message(iso(900)),
    ]);

    expect(closed).toHaveLength(1);
    expect(closed[0].begin.toISOString()).toBe(iso(210));
  });

  it('lets idle ride over one moving fix when maxInactiveS allows it', () => {
    const idle = new CalculatorRunner(
      calculatorSchema.parse({
        ...BUILTIN_CALCULATORS.idle,
        slug: 'idle',
        behavior: { ...BUILTIN_CALCULATORS.idle.behavior, maxInactiveS: 30 },
      })
    );
    const fixes = [];
    for (let t = 0; t <= 600; t += 10) fixes.push(message(iso(t), { speed: t === 300 ? 8 : 0 }));
    fixes.push(message(iso(610), { ignition: false }), message(iso(700), { ignition: false }));

    const { closed } = run(idle, fixes);

    expect(closed).toHaveLength(1);
    expect(closed[0].begin.toISOString()).toBe(iso(0));
    expect(closed[0].end.toISOString()).toBe(iso(600));
  });
});

describe('route on a long interval', () => {
  it('keeps the whole shape, start to end, under the cap', () => {
    const fixes = drive(0, 11_999, 0, 1);
    const calc = trip();
    const result = run(calc, fixes);
    const interval = calc.finish(result.state, new Date(iso(11_999)));

    const route = decode(String(interval?.metrics.route));
    expect(route.length).toBeLessThanOrEqual(ROUTE_CAP);
    expect(route.length).toBeGreaterThan(ROUTE_CAP / 2);
    expect(route[0][0]).toBeCloseTo(fixes[0].lat ?? 0, 5);
    expect(route.at(-1)?.[0]).toBeCloseTo(fixes.at(-1)?.lat ?? 0, 5);
  });
});
