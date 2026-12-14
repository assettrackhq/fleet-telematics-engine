import { vi } from 'vitest';
import type { IntervalRecord, StateWrite } from '../../../context.js';
import type { JobContext } from '../../../jobContext.js';

/**
 * An in-memory host for the engine's ports: states round-trip JSON as Redis
 * would, intervals land in `written`, everything else answers "nothing".
 * Override a port by passing it; a test that cares about a call asserts on the
 * `vi.fn` it passed in.
 */
export function fakeJobContext(overrides: Partial<JobContext> = {}) {
  const store = new Map<string, string>();
  const written: IntervalRecord[] = [];
  const ctx: JobContext = {
    log: { warn: () => {} },
    profiles: async () => new Map(),
    geofences: async () => new Map(),
    driverSpans: async () => new Map(),
    sensorDefinitions: async () => new Map(),
    states: {
      async getBatch<T>(names: string[], deviceIds: string[]) {
        const out = new Map<string, Map<string, T>>();
        for (const device of deviceIds) {
          const perName = new Map<string, T>();
          for (const name of names) {
            const raw = store.get(`${name}:${device}`);
            if (raw) perName.set(name, JSON.parse(raw) as T);
          }
          out.set(device, perName);
        }
        return out;
      },
      async setBatch(writes: StateWrite[]) {
        for (const w of writes)
          store.set(`${w.calculatorName}:${w.deviceKey}`, JSON.stringify(w.state));
      },
    },
    intervals: {
      write: vi.fn(async (records: IntervalRecord[]) => {
        written.push(...records);
      }),
      removeEngineWritten: async () => 0,
    },
    devices: {
      tracked: async () => [],
      get: async () => null,
      identWindows: async () => [],
    },
    telemetry: {
      latestPositions: async () => new Map(),
      range: async () => [],
      silences: async () => new Map(),
    },
    ...overrides,
  };
  return { ctx, written, store };
}
