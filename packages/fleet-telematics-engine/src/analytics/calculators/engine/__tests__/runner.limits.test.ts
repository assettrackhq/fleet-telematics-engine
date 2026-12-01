import { describe, expect, it } from 'vitest';
import { message, run, runner } from './runner.fixtures.js';

describe('minActiveS', () => {
  it('ignores a single sample over the limit', () => {
    // One GPS spike is not speeding, and a fleet where it is reads as a fleet
    // of speeders.
    const { closed, state } = run(runner({ behavior: { minActiveS: 30 } }), [
      message('2026-08-26T10:00:00Z', { speed: 120 }),
      message('2026-08-26T10:00:10Z', { speed: 40 }),
      message('2026-08-26T10:00:20Z', { speed: 40 }),
    ]);

    expect(closed).toHaveLength(0);
    expect(state.openedAt).toBeUndefined();
  });

  it('opens at the moment the condition began, not when the debounce expired', () => {
    // A trip that started at 09:00 did not start at 09:01 because the engine
    // waited a minute to be sure.
    const { closed } = run(
      runner({ behavior: { minActiveS: 30, maxInactiveS: 0, minDurationS: 0 } }),
      [
        message('2026-08-26T10:00:00Z', { speed: 120 }),
        message('2026-08-26T10:00:40Z', { speed: 120 }),
        message('2026-08-26T10:01:00Z', { speed: 10 }),
        message('2026-08-26T10:01:30Z', { speed: 10 }),
      ]
    );

    expect(closed).toHaveLength(1);
    expect(closed[0].begin.toISOString()).toBe('2026-08-26T10:00:00.000Z');
  });
});

describe('maxInactiveS', () => {
  it('merges a gap shorter than the window', () => {
    // A stop at a traffic light is not the end of a trip.
    const { closed } = run(
      runner({
        selectors: [{ type: 'expression', expr: '$speed > 3' }],
        behavior: { minActiveS: 0, maxInactiveS: 120, minDurationS: 0 },
      }),
      [
        message('2026-08-26T10:00:00Z', { speed: 50 }),
        message('2026-08-26T10:01:00Z', { speed: 0 }),
        message('2026-08-26T10:02:00Z', { speed: 50 }),
        message('2026-08-26T10:03:00Z', { speed: 50 }),
      ]
    );

    expect(closed).toHaveLength(0);
  });

  it('splits a gap longer than the window', () => {
    const { closed } = run(
      runner({
        selectors: [{ type: 'expression', expr: '$speed > 3' }],
        behavior: { minActiveS: 0, maxInactiveS: 60, minDurationS: 0 },
      }),
      [
        message('2026-08-26T10:00:00Z', { speed: 50 }),
        message('2026-08-26T10:01:00Z', { speed: 0 }),
        message('2026-08-26T10:05:00Z', { speed: 0 }),
      ]
    );

    expect(closed).toHaveLength(1);
    expect(closed[0].end.toISOString()).toBe('2026-08-26T10:00:00.000Z');
  });
});

describe('minDurationS', () => {
  it('drops an interval shorter than the floor rather than storing it', () => {
    // Storing it anyway would make the setting a lie.
    const { closed } = run(
      runner({ behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 300 } }),
      [
        message('2026-08-26T10:00:00Z', { speed: 120 }),
        message('2026-08-26T10:00:30Z', { speed: 10 }),
        message('2026-08-26T10:01:00Z', { speed: 10 }),
      ]
    );

    expect(closed).toHaveLength(0);
  });
});

describe('maxDurationS', () => {
  /**
   * Not `maxActiveS`, which force-closes and stores what it closed. This
   * discards, and the difference is what separates a stop from a parking:
   * clamping an hour of standing still to five minutes would file it as a stop
   * while the parking calculator recorded the same hour, counting the minutes
   * twice.
   */
  it('discards an interval past its ceiling rather than truncating it', () => {
    const stop = runner({
      slug: 'stop',
      selectors: [{ type: 'expression', expr: '$speed == 0' }],
      counters: [{ type: 'duration', as: 'duration' }],
      behavior: { minActiveS: 60, maxInactiveS: 0, minDurationS: 60, maxDurationS: 300 },
    });

    const { closed } = run(stop, [
      message('2026-08-26T10:00:00Z', { speed: 0 }),
      message('2026-08-26T10:04:00Z', { speed: 0 }),
      // Ten minutes standing still: a parking, and this calculator must say
      // nothing about it rather than reporting its first five minutes.
      message('2026-08-26T10:10:00Z', { speed: 0 }),
      message('2026-08-26T10:11:00Z', { speed: 30 }),
    ]);

    expect(closed).toHaveLength(0);
  });

  it('keeps one inside the ceiling, at its real length', () => {
    const stop = runner({
      slug: 'stop',
      selectors: [{ type: 'expression', expr: '$speed == 0' }],
      counters: [{ type: 'duration', as: 'duration' }],
      behavior: { minActiveS: 60, maxInactiveS: 0, minDurationS: 60, maxDurationS: 300 },
    });

    const { closed } = run(stop, [
      message('2026-08-26T10:00:00Z', { speed: 0 }),
      message('2026-08-26T10:04:00Z', { speed: 0 }),
      message('2026-08-26T10:04:30Z', { speed: 30 }),
    ]);

    expect(closed).toHaveLength(1);
    // Four minutes, not four and a half: the interval ends at the last message
    // that was still stationary, because the vehicle moved off at some unknown
    // point in the half minute after it. The dynamic rule this replaces would
    // have said sixty seconds — it fired the moment its minimum elapsed and
    // never looked again.
    expect(closed[0].metrics.duration).toBe(240);
  });
});
