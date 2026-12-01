import type { TelemetryRow } from 'fleet-telematics-store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IntervalBackfill } from '../backfill.js';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { fakeJobContext } from './fakeContext.js';
import { FROM, ROWS, TO } from './backfill.fixtures.js';

const VEHICLE = { deviceId: 'veh_1', tenantId: 'org_1' };
const { processMock } = vi.hoisted(() => ({ processMock: vi.fn() }));
const config = { current: {} as Record<string, unknown> };

vi.mock('../IntervalEngine.js', () => ({
  IntervalEngine: class {
    process = processMock;
  },
}));


function setup(rows: TelemetryRow[], vehicle: { deviceId: string; tenantId: string } | null = VEHICLE) {
  const removeEngineWritten = vi.fn(async (..._args: unknown[]) => 1);
  const range = vi.fn(async (..._args: unknown[]) => rows);
  const setBatch = vi.fn(async (..._args: unknown[]): Promise<void> => {});
  const { ctx } = fakeJobContext({
    devices: {
      tracked: async () => [],
      get: async () => vehicle,
      identWindows: async () => [{ ident: 'dev-1', from: FROM, to: TO }],
    },
    telemetry: { latestPositions: async () => new Map(), range: range as never },
    profiles: async () => new Map([['veh_1', { config: config.current }]]) as never,
    intervals: { write: async () => {}, removeEngineWritten },
  });
  ctx.states.setBatch = setBatch;
  return { ctx, removeEngineWritten, range, setBatch };
}

beforeEach(() => {
  vi.clearAllMocks();
  config.current = {};
  processMock.mockResolvedValue({ intervalsWritten: 2, transitions: [] });
});

describe('IntervalBackfill', () => {
  it('replays the range through the engine and reports what it replaced', async () => {
    const { ctx, removeEngineWritten, range } = setup(ROWS);

    const result = await new IntervalBackfill(ctx).run({
      vehicleId: 'veh_1',
      from: FROM,
      to: TO,
    });

    expect(result).toEqual({ messagesReplayed: 2, intervalsWritten: 2, intervalsReplaced: 1 });
    expect(range).toHaveBeenCalledWith('dev-1', FROM, TO);
    // Overlap, not containment — and only what the engine wrote.
    expect(removeEngineWritten).toHaveBeenCalledWith('veh_1', FROM, TO);

    expect(processMock).toHaveBeenCalledTimes(1);
    const batch = processMock.mock.calls[0][0] as Array<{
      vehicleId: string;
      organizationId: string;
      messages: Array<{ timestamp: Date; speed: number }>;
    }>;
    expect(batch).toHaveLength(1);
    expect(batch[0].vehicleId).toBe('veh_1');
    expect(batch[0].organizationId).toBe('org_1');
    expect(batch[0].messages.map((m) => m.timestamp.toISOString())).toEqual([
      '2026-08-26T10:00:00.000Z',
      '2026-08-26T10:30:00.000Z',
    ]);
  });

  it('clears every builtin calculator state, plus resolved custom slugs', async () => {
    config.current = { 'my-speeding': {} };
    const { ctx, setBatch } = setup(ROWS);

    await new IntervalBackfill(ctx).run({ vehicleId: 'veh_1', from: FROM, to: TO });

    expect(setBatch).toHaveBeenCalledTimes(1);
    const writes = setBatch.mock.calls[0][0] as Array<{ calculatorName: string }>;
    const keys = writes.map((w) => w.calculatorName);
    for (const slug of Object.keys(BUILTIN_CALCULATORS)) {
      expect(keys).toContain(`interval:${slug}`);
    }
    // A slug removed from the configuration still has state in Redis; leaving
    // it would let a deleted calculator close one last interval after replay.
    expect(keys).toContain('interval:my-speeding');
  });

  it('replays identically when the same range runs twice', async () => {
    const { ctx } = setup(ROWS);
    const backfill = new IntervalBackfill(ctx);

    await backfill.run({ vehicleId: 'veh_1', from: FROM, to: TO });
    await backfill.run({ vehicleId: 'veh_1', from: FROM, to: TO });

    expect(processMock).toHaveBeenCalledTimes(2);
    expect(processMock.mock.calls[1]).toEqual(processMock.mock.calls[0]);
  });

  it('refuses a range wider than telemetry retention instead of replaying nothing', async () => {
    const { ctx, removeEngineWritten, setBatch } = setup(ROWS);

    await expect(
      new IntervalBackfill(ctx).run({
        vehicleId: 'veh_1',
        from: FROM,
        to: new Date(FROM.getTime() + 8 * 86_400_000),
      })
    ).rejects.toThrow(/kept for 7 days/);

    expect(removeEngineWritten).not.toHaveBeenCalled();
    expect(setBatch).not.toHaveBeenCalled();
    expect(processMock).not.toHaveBeenCalled();
  });

  it('refuses a range that ends before it begins', async () => {
    const { ctx, removeEngineWritten } = setup(ROWS);

    await expect(
      new IntervalBackfill(ctx).run({ vehicleId: 'veh_1', from: TO, to: FROM })
    ).rejects.toThrow(/ends before it begins/);

    expect(removeEngineWritten).not.toHaveBeenCalled();
  });

  it('returns zeros without deleting when storage has nothing for the range', async () => {
    const { ctx, removeEngineWritten, setBatch } = setup([]);

    const result = await new IntervalBackfill(ctx).run({
      vehicleId: 'veh_1',
      from: FROM,
      to: TO,
    });

    expect(result).toEqual({ messagesReplayed: 0, intervalsWritten: 0, intervalsReplaced: 0 });
    expect(removeEngineWritten).not.toHaveBeenCalled();
    expect(setBatch).not.toHaveBeenCalled();
    expect(processMock).not.toHaveBeenCalled();
  });

  it('throws when the vehicle has no device to replay', async () => {
    const { ctx, removeEngineWritten } = setup(ROWS, null);
    await expect(
      new IntervalBackfill(ctx).run({ vehicleId: 'veh_1', from: FROM, to: TO })
    ).rejects.toThrow(/no device/);

    expect(removeEngineWritten).not.toHaveBeenCalled();
  });
});
