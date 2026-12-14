import { describe, expect, it } from 'vitest';
import type { Silence } from '../../../jobContext.js';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { ConnectivityMonitor } from '../connectivity.js';
import { fakeJobContext } from './fakeContext.js';

/**
 * An outage is the stretch between two stored messages, so it ends at the
 * first message after the silence and is found even when the monitor did not
 * run while it lasted. The built-in threshold is 900 s.
 */

const VEHICLE = { deviceId: 'veh_1', tenantId: 'org_1', ident: 'dev-1' };
const STATE_KEY = 'interval:connectivity-monitor';
const at = (hhmm: string) => new Date(`2026-08-26T${hhmm}:00.000Z`);

function build(options: {
  state?: Record<string, string>;
  notifications?: Record<string, unknown>;
  behavior?: Record<string, unknown>;
  lastSeen: string;
  silences?: Silence[];
}) {
  const calls: string[] = [];
  const asked: Array<{ after: Map<string, Date>; atLeastS: number }> = [];
  const { ctx, written, store } = fakeJobContext({
    devices: {
      tracked: async () => [VEHICLE],
      get: async () => null,
      identWindows: async () => [],
    },
    profiles: async () =>
      new Map([
        [
          VEHICLE.deviceId,
          {
            config: {
              connectivity: {
                ...BUILTIN_CALCULATORS.connectivity,
                ...(options.notifications && { notifications: options.notifications }),
                ...(options.behavior && {
                  behavior: { ...BUILTIN_CALCULATORS.connectivity.behavior, ...options.behavior },
                }),
              },
            },
          },
        ],
      ]) as never,
    telemetry: {
      latestPositions: async () =>
        new Map([
          [
            'dev-1',
            { ident: 'dev-1', timestamp: at(options.lastSeen).toISOString(), lat: 59.3, lon: 18.1 },
          ],
        ]) as never,
      range: async () => [],
      silences: async (after, atLeastS) => {
        asked.push({ after, atLeastS });
        return new Map([['dev-1', options.silences ?? []]]);
      },
    },
  });
  if (options.state) {
    store.set(`${STATE_KEY}:${VEHICLE.deviceId}`, JSON.stringify(options.state));
  }
  const write = ctx.intervals.write;
  ctx.intervals.write = async (rows) => {
    calls.push('rows');
    await write(rows);
  };
  const setBatch = ctx.states.setBatch;
  ctx.states.setBatch = async (writes) => {
    calls.push('state');
    await setBatch(writes);
  };
  const state = () => JSON.parse(store.get(`${STATE_KEY}:${VEHICLE.deviceId}`) ?? 'null');
  return { monitor: new ConnectivityMonitor(ctx), written, state, calls, asked };
}

describe('ConnectivityMonitor reads outages off the stored messages', () => {
  it('ends an outage at the first message after it, not at the latest one', async () => {
    const { monitor, written } = build({
      state: { since: at('10:00').toISOString() },
      lastSeen: '10:40',
      silences: [{ begin: at('10:00'), end: at('10:20') }],
    });

    await monitor.run(at('10:41'));

    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ begin: at('10:00'), end: at('10:20') });
    expect(written[0]?.metrics).toEqual({ duration: 1200 });
  });

  it('records an outage that began and ended between two runs', async () => {
    const { monitor, written, asked } = build({
      state: { seen: at('10:00').toISOString() },
      lastSeen: '11:00',
      silences: [{ begin: at('10:10'), end: at('10:40') }],
    });

    await monitor.run(at('11:01'));

    expect(asked[0]?.after.get('dev-1')).toEqual(at('10:00'));
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ begin: at('10:10'), end: at('10:40') });
  });

  it('leaves a gap shorter than the threshold out', async () => {
    const { monitor, written } = build({
      state: { seen: at('10:00').toISOString() },
      lastSeen: '11:00',
      silences: [{ begin: at('10:10'), end: at('10:20') }],
    });

    await monitor.run(at('11:01'));

    expect(written).toEqual([]);
  });

  it('opens a silence from the last message and searches from it next time', async () => {
    const { monitor, state } = build({
      state: { seen: at('09:00').toISOString() },
      lastSeen: '10:00',
    });

    await expect(monitor.run(at('10:30'))).resolves.toMatchObject({ opened: 1, closed: 0 });
    expect(state()).toEqual({ since: at('10:00').toISOString(), seen: at('10:00').toISOString() });
  });

  it('does not count an open silence twice', async () => {
    const since = at('10:00').toISOString();
    const { monitor, asked } = build({ state: { since, seen: since }, lastSeen: '10:00' });

    await expect(monitor.run(at('10:45'))).resolves.toEqual({
      opened: 0,
      closed: 0,
      transitions: [],
    });
    expect(asked).toEqual([]);
  });

  it('stores the outage before the state that says it is over', async () => {
    const { monitor, calls } = build({
      state: { since: at('10:00').toISOString() },
      lastSeen: '10:40',
      silences: [{ begin: at('10:00'), end: at('10:20') }],
    });

    await monitor.run(at('10:41'));

    expect(calls).toEqual(['rows', 'state']);
  });

  it('announces a silence it opens and one it closes, with the ids the engine would give them', async () => {
    const { monitor } = build({
      state: { since: at('09:00').toISOString() },
      lastSeen: '10:00',
      silences: [{ begin: at('09:00'), end: at('09:40') }],
    });

    const result = await monitor.run(at('10:30'));

    expect(result.transitions).toEqual([
      {
        id: `connectivity:end:veh_1::${at('09:00').toISOString()}`,
        vehicleId: 'veh_1',
        type: 'connectivity:end',
        timestamp: at('09:40'),
        data: { duration: 2400 },
      },
      {
        id: `connectivity:start:veh_1::${at('10:00').toISOString()}`,
        vehicleId: 'veh_1',
        type: 'connectivity:start',
        timestamp: at('10:00'),
        lat: 59.3,
        lon: 18.1,
        data: {},
      },
    ]);
  });

  it('announces the start of a silence no run saw open together with its end', async () => {
    const { monitor } = build({
      state: { seen: at('10:00').toISOString() },
      lastSeen: '11:00',
      silences: [{ begin: at('10:10'), end: at('10:40') }],
    });

    const result = await monitor.run(at('11:01'));

    expect(result.transitions.map((t) => t.id)).toEqual([
      `connectivity:start:veh_1::${at('10:10').toISOString()}`,
      `connectivity:end:veh_1::${at('10:10').toISOString()}`,
    ]);
    expect(result.transitions[0]).toEqual({
      id: `connectivity:start:veh_1::${at('10:10').toISOString()}`,
      vehicleId: 'veh_1',
      type: 'connectivity:start',
      timestamp: at('10:10'),
      data: {},
    });
  });

  it('opens a silence only once it is long enough to be stored, so its end follows', async () => {
    const quiet = { behavior: { minActiveS: 900, minDurationS: 3600 } };
    const early = build({
      ...quiet,
      state: { seen: at('09:00').toISOString() },
      lastSeen: '10:00',
    });
    await expect(early.monitor.run(at('10:30'))).resolves.toMatchObject({
      opened: 0,
      transitions: [],
    });

    const late = build({ ...quiet, state: { seen: at('09:00').toISOString() }, lastSeen: '10:00' });
    const result = await late.monitor.run(at('11:00'));
    expect(result).toMatchObject({ opened: 1 });
    expect(result.transitions.map((t) => t.type)).toEqual(['connectivity:start']);
  });

  it('announces nothing when the calculator asked for nothing', async () => {
    const { monitor } = build({
      state: { since: at('09:00').toISOString() },
      lastSeen: '10:00',
      silences: [{ begin: at('09:00'), end: at('09:40') }],
      notifications: { onStart: null, onEnd: null },
    });

    await expect(monitor.run(at('10:30'))).resolves.toEqual({
      opened: 1,
      closed: 1,
      transitions: [],
    });
  });
});
