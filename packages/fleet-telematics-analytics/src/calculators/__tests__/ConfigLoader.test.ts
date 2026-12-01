import { describe, expect, it } from 'vitest';
import type { EventConfigEntry } from '../eventConfig.js';
import type { EventConfigMap } from '../ConfigLoader.js';
import { createConfigLoader } from '../ConfigLoader.js';

/**
 * The admin screens are where an operator sets the speeding limit and the idle
 * timeout. Those values reach the calculators through this loader, and for a
 * long time they did not: it looked configs up under `SPEEDING_START` and
 * `IDLE_START`, keys that have never existed — the map is keyed by slug, which
 * is `speeding` and `idle`. Every lookup missed and the built-in defaults were
 * used instead, so changing the threshold in the UI had no effect whatsoever.
 */

function entry(slug: string, triggerConfig: Record<string, unknown>): EventConfigEntry {
  return {
    id: `cfg-${slug}`,
    slug,
    name: slug,
    organizationId: null,
    domain: 'ECO_DRIVING',
    severity: 'WARNING',
    triggerType: 'THRESHOLD',
    effectiveTriggerConfig: triggerConfig,
    isEnabled: true,
  } as unknown as EventConfigEntry;
}

function mapOf(...configs: EventConfigEntry[]): EventConfigMap {
  return new Map(configs.map((c) => [c.slug, c]));
}

// The loader only needs the service for its async paths, which these do not use.
const loader = createConfigLoader(null as never);
const inject = (calculator: string, configMap: EventConfigMap) =>
  loader.injectConfigsIntoState('veh1', {}, calculator, configMap);

describe('ConfigLoader — speeding', () => {
  it('finds the speeding config by its slug', () => {
    const state = inject('speed', mapOf(entry('speeding', { value: 70, minDuration: 5 })));
    expect(state.configThreshold).toBe(70);
  });

  it('converts the configured seconds into the milliseconds the calculator compares', () => {
    // A stored `minDuration: 5` means five seconds. Passed through unchanged it
    // would read as five milliseconds, and a single sample over the limit would
    // count as sustained speeding.
    const state = inject('speed', mapOf(entry('speeding', { value: 70, minDuration: 5 })));
    expect(state.configMinDuration).toBe(5000);
  });

  it('reads only the canonical keys, not the pre-#272 `threshold` / `minDurationMs`', () => {
    const state = inject('speed', mapOf(entry('speeding', { threshold: 55, minDurationMs: 4000 })));
    expect(state.configThreshold).toBeUndefined();
    expect(state.configMinDuration).toBeUndefined();
  });

  it('leaves the calculator on its own defaults when nothing is configured', () => {
    const state = inject('speed', mapOf());
    expect(state.configThreshold).toBeUndefined();
    expect(state.configMinDuration).toBeUndefined();
  });
});

describe('ConfigLoader — idle', () => {
  it('finds the idle config by its slug and takes only its duration', () => {
    // The condition is there to be shown; the calculator's own ignition and
    // speed checks decide what idling is.
    const idle = { condition: { field: 'movement', operator: 'eq', value: 0 }, minDuration: 300 };
    const state = inject('idle', mapOf(entry('idle', idle)));
    expect(state).toEqual({ configMinDuration: 300_000 });
  });
});

describe('ConfigLoader — harsh driving', () => {
  it('still reads the harsh thresholds it always read correctly', () => {
    const state = inject(
      'harsh',
      mapOf(
        entry('harsh_acceleration', { value: 2.5 }),
        entry('harsh_braking', { value: 3 }),
        entry('harsh_cornering', { value: 2 })
      )
    );
    expect(state.configAccelThreshold).toBe(2.5);
    expect(state.configBrakeThreshold).toBe(3);
    expect(state.configCornerThreshold).toBe(2);
  });
});

/**
 * Calculator state is persisted in Redis between batches. A value injected from
 * a config that an admin has since removed must not survive in that state, or
 * the calculator keeps using the removed override instead of its default.
 */
describe('ConfigLoader — a removed config', () => {
  const persisted = (calculator: string, state: Record<string, unknown>) =>
    loader.injectConfigsIntoState('veh1', state, calculator, mapOf());

  it('drops the speeding threshold and duration once the speeding type is gone', () => {
    const state = persisted('speed', { configThreshold: 80, configMinDuration: 9000, maxSpeed: 0 });
    expect(state).not.toHaveProperty('configThreshold');
    expect(state).not.toHaveProperty('configMinDuration');
    expect(state.maxSpeed).toBe(0);
  });

  it('drops the idle duration once the idle type is gone', () => {
    const state = persisted('idle', { configMinDuration: 300_000 });
    expect(state).not.toHaveProperty('configMinDuration');
  });

  it('drops each harsh threshold whose type is gone, keeping the ones still configured', () => {
    const state = loader.injectConfigsIntoState(
      'veh1',
      { configAccelThreshold: 2.5, configBrakeThreshold: 3, configCornerThreshold: 2 },
      'harsh',
      mapOf(entry('harsh_braking', { value: 4 }))
    );
    expect(state).not.toHaveProperty('configAccelThreshold');
    expect(state.configBrakeThreshold).toBe(4);
    expect(state).not.toHaveProperty('configCornerThreshold');
  });

  it('drops a speeding threshold the config still lists but no longer sets', () => {
    const state = loader.injectConfigsIntoState(
      'veh1',
      { configThreshold: 80 },
      'speed',
      mapOf(entry('speeding', { minDuration: 5 }))
    );
    expect(state).not.toHaveProperty('configThreshold');
    expect(state.configMinDuration).toBe(5000);
  });
});
