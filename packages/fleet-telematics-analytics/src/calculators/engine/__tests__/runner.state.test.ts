import { describe, expect, it } from 'vitest';
import { CONTEXT, message, run, runner } from './runner.fixtures.js';

describe('minDistanceKm', () => {
  /**
   * A duration floor alone cannot say what a trip is: a vehicle shunting around
   * a yard clears any time limit without going anywhere. Without this, every
   * manoeuvre became a trip the moment the readers switched off the events.
   */
  it('drops an interval that went nowhere, however long it lasted', () => {
    const yard = runner({
      slug: 'trip',
      selectors: [{ type: 'expression', expr: '$speed > 3' }],
      counters: [
        { type: 'duration', as: 'duration' },
        { type: 'distance', as: 'distance' },
      ],
      behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 60, minDistanceKm: 0.3 },
    });

    const { closed } = run(yard, [
      message('2026-08-26T10:00:00Z', { speed: 10, lat: 59.33, lon: 18.06 }),
      message('2026-08-26T10:02:00Z', { speed: 10, lat: 59.3301, lon: 18.0601 }),
      message('2026-08-26T10:03:00Z', { speed: 0, lat: 59.3301, lon: 18.0601 }),
    ]);

    expect(closed).toHaveLength(0);
  });

  it('keeps one that covered the distance', () => {
    const road = runner({
      slug: 'trip',
      selectors: [{ type: 'expression', expr: '$speed > 3' }],
      counters: [
        { type: 'duration', as: 'duration' },
        { type: 'distance', as: 'distance' },
      ],
      behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 60, minDistanceKm: 0.3 },
    });

    const { closed } = run(road, [
      message('2026-08-26T10:00:00Z', { speed: 50, lat: 59.33, lon: 18.06 }),
      message('2026-08-26T10:02:00Z', { speed: 50, lat: 59.34, lon: 18.06 }),
      message('2026-08-26T10:03:00Z', { speed: 0, lat: 59.34, lon: 18.06 }),
    ]);

    expect(closed).toHaveLength(1);
    expect(closed[0].metrics.distance).toBeGreaterThan(0.3);
  });
});

describe('maxActiveS', () => {
  it('force-closes so a stuck sensor cannot hold an interval open for ever', () => {
    // An interval that never closes never becomes a row anyone can read.
    const { closed } = run(
      runner({ behavior: { minActiveS: 0, maxActiveS: 60, maxInactiveS: 0, minDurationS: 0 } }),
      [
        message('2026-08-26T10:00:00Z', { speed: 120 }),
        message('2026-08-26T10:00:30Z', { speed: 120 }),
        message('2026-08-26T10:02:00Z', { speed: 120 }),
      ]
    );

    expect(closed).toHaveLength(1);
  });
});

describe('counters', () => {
  it('records the maximum over the interval, not the last reading', () => {
    const { closed } = run(
      runner({ behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 } }),
      [
        message('2026-08-26T10:00:00Z', { speed: 120 }),
        message('2026-08-26T10:00:30Z', { speed: 150 }),
        message('2026-08-26T10:01:00Z', { speed: 100 }),
        message('2026-08-26T10:01:30Z', { speed: 10 }),
        message('2026-08-26T10:02:00Z', { speed: 10 }),
      ]
    );

    expect(closed[0].metrics.maxSpeed).toBe(150);
    expect(closed[0].metrics.duration).toBe(60);
  });
});

describe('state across batches', () => {
  it('keeps the counters when an interval spans two runs', () => {
    // Ingestion is batched and the state between batches is JSON in Redis. An
    // accumulator held in the instance would give this interval a maximum of
    // 100 instead of 150 — silently, and only on the long intervals.
    const calc = runner({ behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 } });

    let state = calc.process(message('2026-08-26T10:00:00Z', { speed: 120 }), {}, CONTEXT).state;
    state = calc.process(message('2026-08-26T10:00:30Z', { speed: 150 }), state, CONTEXT).state;

    // The round trip a Redis write and read would do.
    state = JSON.parse(JSON.stringify(state));

    const fresh = runner({ behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 } });
    const after = fresh.process(message('2026-08-26T10:01:00Z', { speed: 100 }), state, CONTEXT);
    const closed = fresh.process(
      message('2026-08-26T10:01:30Z', { speed: 10 }),
      after.state,
      CONTEXT
    );

    expect(closed.closed[0].metrics.maxSpeed).toBe(150);
  });
});

describe('counters cover the whole interval', () => {
  it('accumulates from the moment the condition held, not from when it opened', () => {
    // With minActiveS set, those are different instants. Accumulating from the
    // open would report a ten-minute trip as nine and lose its first segment of
    // distance — which is what the smoke test found.
    const { closed } = run(
      runner({
        selectors: [{ type: 'expression', expr: '$speed > 3' }],
        behavior: { minActiveS: 60, maxInactiveS: 0, minDurationS: 0 },
        counters: [
          { type: 'duration', as: 'duration' },
          { type: 'parameter', sensor: 'speed', method: 'min', as: 'minSpeed' },
        ],
      }),
      [
        message('2026-08-26T10:00:00Z', { speed: 40 }),
        message('2026-08-26T10:01:00Z', { speed: 60 }),
        message('2026-08-26T10:02:00Z', { speed: 60 }),
        message('2026-08-26T10:03:00Z', { speed: 0 }),
        message('2026-08-26T10:04:00Z', { speed: 0 }),
      ]
    );

    expect(closed).toHaveLength(1);
    // The 40 at 10:00 is inside the interval, so it is the minimum.
    expect(closed[0].metrics.minSpeed).toBe(40);
  });

  it('reports the interval its own length, not the span of its samples', () => {
    // A vehicle reporting every five minutes would otherwise make an hour-long
    // stop read as fifty-five.
    const { closed } = run(
      runner({
        selectors: [{ type: 'expression', expr: '$speed > 3' }],
        behavior: { minActiveS: 60, maxInactiveS: 0, minDurationS: 0 },
      }),
      [
        message('2026-08-26T10:00:00Z', { speed: 50 }),
        message('2026-08-26T10:10:00Z', { speed: 50 }),
        message('2026-08-26T10:20:00Z', { speed: 0 }),
        message('2026-08-26T10:30:00Z', { speed: 0 }),
      ]
    );

    const span = (closed[0].end.getTime() - closed[0].begin.getTime()) / 1000;
    expect(closed[0].metrics.duration).toBe(span);
  });

  it('forgets what a pending run accumulated when it never opens', () => {
    const { state } = run(runner({ behavior: { minActiveS: 300 } }), [
      message('2026-08-26T10:00:00Z', { speed: 120 }),
      message('2026-08-26T10:00:30Z', { speed: 10 }),
    ]);

    expect(state.counters).toBeUndefined();
  });
});
