import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntervalRecord, StateWrite } from '../../../context.js';
import type { PartitionedState } from '../partitions.js';
import { IntervalSweeper } from '../sweeper.js';
import { fakeJobContext } from './fakeContext.js';

/**
 * `CalculatorRunner.finish` had zero call sites: an interval still open when
 * messages stopped never became a row and the Redis TTL deleted it silently.
 * These pin the sweeper that now calls it — stale states flush at the last
 * active message, fresh ones are left alone.
 */

const profile = { current: new Map<string, unknown>() };

function calculator(overrides: Record<string, unknown> = {}) {
  return {
    severity: 'LOW',
    isEnabled: true,
    partitionBy: null,
    selectors: [{ type: 'expression', expr: '$speed > 3' }],
    behavior: { minActiveS: 0, maxInactiveS: 60, minDurationS: 0 },
    counters: [{ type: 'duration', as: 'duration' }],
    notifications: { onStart: null, onEnd: null },
    ...overrides,
  };
}

function setup(partitioned: PartitionedState) {
  const write = vi.fn(async (_records: IntervalRecord[]) => {});
  const setBatch = vi.fn(async (_writes: StateWrite[]) => {});
  const { ctx } = fakeJobContext({
    devices: {
      tracked: async () => [{ deviceId: 'veh_1', tenantId: 'org_1', ident: 'dev-1' }],
      get: async () => null,
      identWindows: async () => [],
    },
    profiles: async () => profile.current as never,
    intervals: { write, removeEngineWritten: async () => 0 },
  });
  ctx.states.getBatch = (async () =>
    new Map([['veh_1', new Map([['interval:trip', partitioned]])]])) as never;
  ctx.states.setBatch = setBatch;
  return { ctx, write, setBatch };
}

const NOW = new Date('2026-08-26T12:00:00Z');
const TWO_HOURS_AGO = new Date('2026-08-26T10:00:00Z').toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  profile.current = new Map([['veh_1', { config: { trip: calculator() } }]]);
});

describe('IntervalSweeper', () => {
  it('flushes a state idle past maxInactiveS, ending at the last active message', async () => {
    const { ctx, write, setBatch } = setup({
      '': { openedAt: TWO_HOURS_AGO, lastActiveAt: TWO_HOURS_AGO },
    });

    const result = await new IntervalSweeper(ctx).sweep(NOW);

    expect(result).toEqual({ vehiclesChecked: 1, intervalsWritten: 1, transitions: [] });
    expect(write).toHaveBeenCalledTimes(1);
    const rows = write.mock.calls[0]?.[0] as IntervalRecord[];
    expect(rows[0].begin.toISOString()).toBe(TWO_HOURS_AGO);
    // Ends when the vehicle was last seen, not when the sweep noticed: two
    // hours of silence are not a two-hour trip.
    expect(rows[0].end.toISOString()).toBe(TWO_HOURS_AGO);

    // The cleared state is written back — otherwise every sweep would close
    // the same interval again.
    expect(setBatch).toHaveBeenCalledTimes(1);
    const writes = setBatch.mock.calls[0]?.[0] as unknown as Array<{
      state: PartitionedState;
    }>;
    expect(writes[0].state).toEqual({});
  });

  it('leaves an interval idle inside its window alone', async () => {
    const { ctx, write, setBatch } = setup({
      '': {
        openedAt: TWO_HOURS_AGO,
        lastActiveAt: new Date(NOW.getTime() - 10_000).toISOString(),
      },
    });
    profile.current = new Map([
      ['veh_1', { config: { trip: calculator({ behavior: { maxInactiveS: 600 } }) } }],
    ]);

    const result = await new IntervalSweeper(ctx).sweep(NOW);

    expect(result).toEqual({ vehiclesChecked: 1, intervalsWritten: 0, transitions: [] });
    expect(write).not.toHaveBeenCalled();
    expect(setBatch).not.toHaveBeenCalled();
  });

  it('clears the state even when the interval is dropped below minDurationS', async () => {
    const { ctx, write, setBatch } = setup({
      '': { openedAt: TWO_HOURS_AGO, lastActiveAt: TWO_HOURS_AGO },
    });
    profile.current = new Map([
      ['veh_1', { config: { trip: calculator({ behavior: { minDurationS: 3600 } }) } }],
    ]);

    const result = await new IntervalSweeper(ctx).sweep(NOW);

    expect(result.intervalsWritten).toBe(0);
    expect(write).not.toHaveBeenCalled();
    expect(setBatch).toHaveBeenCalledTimes(1);
  });

  it('announces the end of an interval it closes when the calculator asked, as the engine would', async () => {
    const { ctx } = setup({
      '': { openedAt: TWO_HOURS_AGO, lastActiveAt: TWO_HOURS_AGO },
    });
    profile.current = new Map([
      ['veh_1', { config: { trip: calculator({ notifications: { onStart: null, onEnd: {} } }) } }],
    ]);

    const result = await new IntervalSweeper(ctx).sweep(NOW);

    expect(result.transitions).toEqual([
      {
        id: `trip:end:veh_1::${TWO_HOURS_AGO}`,
        vehicleId: 'veh_1',
        type: 'trip:end',
        timestamp: new Date(TWO_HOURS_AGO),
        data: { duration: 0 },
      },
    ]);
  });

  it('announces nothing for an interval dropped below minDurationS', async () => {
    const { ctx } = setup({
      '': { openedAt: TWO_HOURS_AGO, lastActiveAt: TWO_HOURS_AGO },
    });
    profile.current = new Map([
      [
        'veh_1',
        {
          config: {
            trip: calculator({
              behavior: { minDurationS: 3600 },
              notifications: { onStart: null, onEnd: {} },
            }),
          },
        },
      ],
    ]);

    expect((await new IntervalSweeper(ctx).sweep(NOW)).transitions).toEqual([]);
  });
});
