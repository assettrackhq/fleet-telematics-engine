import type { TelemetryRow, TelemetryStore } from 'fleet-telematics-engine';
import { describe, expect, it } from 'vitest';
import { jobContext } from '../context/jobContext.js';

const T0 = Date.parse('2026-08-26T10:00:00.000Z');

/** A store holding one message per entry of `seconds`, offsets from T0, answering `getRange` as Postgres does. */
function storeOf(seconds: number[]): TelemetryStore {
  const rows = seconds.map((s) => ({
    ident: 'dev-1',
    timestamp: new Date(T0 + s * 1000).toISOString(),
  }));
  return {
    async getRange(ident: string, from: Date, to: Date, limit = 10_000) {
      return rows
        .filter(
          (r) =>
            r.ident === ident &&
            Date.parse(r.timestamp) >= from.getTime() &&
            Date.parse(r.timestamp) <= to.getTime()
        )
        .slice(0, limit) as unknown as TelemetryRow[];
    },
  } as unknown as TelemetryStore;
}

function silences(seconds: number[], fromS: number, atLeastS: number) {
  const ctx = jobContext({
    repos: {} as never,
    log: console as never,
    telemetry: storeOf(seconds),
  });
  return ctx.telemetry.silences(new Map([['dev-1', new Date(T0 + fromS * 1000)]]), atLeastS);
}

const offsets = (gaps: Array<{ begin: Date; end: Date }> | undefined) =>
  (gaps ?? []).map((g) => [(g.begin.getTime() - T0) / 1000, (g.end.getTime() - T0) / 1000]);

describe('telemetry.silences', () => {
  it('returns each gap at or over the threshold, from the message before to the one after', async () => {
    const found = await silences([0, 10, 1000, 1010, 1300, 3000], 0, 900);
    expect(offsets(found.get('dev-1'))).toEqual([
      [10, 1000],
      [1300, 3000],
    ]);
  });

  it('reads past the first page of messages', async () => {
    const seconds = Array.from({ length: 25_000 }, (_, i) => i);
    seconds.push(25_000 + 1000);
    const found = await silences(seconds, 0, 900);
    expect(offsets(found.get('dev-1'))).toEqual([[24_999, 26_000]]);
  });

  it('starts from the given message and leaves an ident without gaps out', async () => {
    expect(offsets((await silences([0, 2000, 2010], 2000, 900)).get('dev-1'))).toEqual([]);
    expect((await silences([0, 10], 0, 900)).has('dev-1')).toBe(false);
  });
});
