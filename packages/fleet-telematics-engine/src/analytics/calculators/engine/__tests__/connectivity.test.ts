import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { ConnectivityMonitor } from '../connectivity.js';
import { fakeJobContext } from './fakeContext.js';

/**
 * The monitor reads "last seen" off the telemetry store, which answers in two
 * shapes: ClickHouse rows are zoned (`…T10:00:00.000Z`) by the time they get
 * here, Postgres rows are not (`… 10:00:00.000`). Gluing a `Z` on made the
 * first an Invalid Date, and the monitor skipped every vehicle in silence.
 */

const VEHICLE = { deviceId: 'veh_1', tenantId: 'org_1', ident: 'dev-1' };
const NOW = new Date('2026-08-26T12:00:00.000Z');

function build(timestamp: string) {
  const setBatch = vi.fn();
  const { ctx } = fakeJobContext({
    devices: {
      tracked: async () => [VEHICLE],
      get: async () => null,
      identWindows: async () => [],
    },
    profiles: async () =>
      new Map([
        [VEHICLE.deviceId, { config: { connectivity: BUILTIN_CALCULATORS.connectivity } }],
      ]) as never,
    telemetry: {
      latestPositions: async () => new Map([['dev-1', { ident: 'dev-1', timestamp }]]) as never,
      range: async () => [],
      silences: async () => new Map(),
    },
  });
  ctx.states.setBatch = setBatch;
  return { monitor: new ConnectivityMonitor(ctx), setStatesBatch: setBatch };
}

describe('ConnectivityMonitor', () => {
  it.each([
    ['zoned, as ClickHouse rows arrive', '2026-08-26T10:00:00.000Z'],
    ['zoneless, as Postgres rows arrive', '2026-08-26 10:00:00.000'],
  ])('opens a silence from a last message %s', async (_, timestamp) => {
    const { monitor, setStatesBatch } = build(timestamp);

    await expect(monitor.run(NOW)).resolves.toMatchObject({ opened: 1, closed: 0 });
    expect(setStatesBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        state: { since: '2026-08-26T10:00:00.000Z', seen: '2026-08-26T10:00:00.000Z' },
      }),
    ]);
  });
});
