import { describe, expect, it, vi } from 'vitest';
import { createContext } from '../clickhouse/context.js';
import { getLatestPositionsByIdentBulk } from '../clickhouse/queries/telemetry.js';

/**
 * "Where is each vehicle now" is the most-run query in the product — every load
 * and every poll of the fleet screen. Answering it from `telemetry` means
 * reading at least one granule per vehicle; `latest_position` holds one row
 * per tracker and answers it outright.
 *
 * What must not change is the answer: a tracker silent for a month still has a
 * last known position, and the fleet list shows it.
 */

interface Captured {
  query: string;
  idents: string[];
}

/** A vehicle the view has never seen — its points predate it. */
type Row = { timestamp: string; unknownToView?: boolean };

function clientReturning(rowsByIdent: Record<string, Row>) {
  const calls: Captured[] = [];
  const client = {
    query: vi.fn(
      async ({ query, query_params }: { query: string; query_params: { idents: string[] } }) => {
        calls.push({ query, idents: query_params.idents });
        const fromView = query.includes('FROM latest_position');

        const rows = query_params.idents
          .filter((ident) => {
            const row = rowsByIdent[ident];
            if (!row) return false;
            return fromView ? !row.unknownToView : true;
          })
          .map((ident) => ({ ident, ...rowsByIdent[ident] }));
        return { json: async () => rows };
      }
    ),
  };
  return { client, calls };
}

const rows = (r: Record<string, Row>) => r;

describe('latest position per vehicle', () => {
  it('answers a whole fleet from the view, in one query', () => {
    const { client, calls } = clientReturning(
      rows({ a: { timestamp: '2026-08-14 10:00:00' }, b: { timestamp: '2026-08-14 10:01:00' } })
    );

    return getLatestPositionsByIdentBulk(createContext(client as never), ['a', 'b']).then(
      (result) => {
        expect([...result.keys()].sort()).toEqual(['a', 'b']);
        expect(calls).toHaveLength(1);
        expect(calls[0].query).toContain('FROM latest_position');
        expect(calls[0].query).toContain('GROUP BY ident');
        expect(calls[0].query).not.toContain('FINAL');
        // Named columns, so the columnar store never reads what nobody asked for.
        expect(calls[0].query).not.toContain('SELECT *');
      }
    );
  });

  it('falls back to the raw table for a vehicle the view has never seen', async () => {
    const { client, calls } = clientReturning(
      rows({
        a: { timestamp: '2026-08-14 10:00:00' },
        ghost: { timestamp: '2026-01-05 08:00:00', unknownToView: true },
      })
    );

    const result = await getLatestPositionsByIdentBulk(createContext(client as never), [
      'a',
      'ghost',
    ]);

    // Zoned on the way out, whichever table answered: the store's unzoned
    // string is read as local time by whoever receives it. See `toIsoUtc`.
    expect(result.get('ghost')?.timestamp).toBe('2026-01-05T08:00:00Z');
    expect(calls).toHaveLength(2);
    // Asked only about what the view could not answer for.
    expect(calls[1].idents).toEqual(['ghost']);
    expect(calls[1].query).toContain('FROM telemetry');
    // Bounded: the fallback never scans past the last week.
    expect(calls[1].query).toContain('INTERVAL 7 DAY');
  });

  it('does not touch the raw table when the view answered for everyone', async () => {
    const { client, calls } = clientReturning(rows({ a: { timestamp: '2026-08-14 10:00:00' } }));

    await getLatestPositionsByIdentBulk(createContext(client as never), ['a']);

    expect(calls).toHaveLength(1);
  });

  it('reads every column of the newest message, not an older one', async () => {
    const { client, calls } = clientReturning(rows({ a: { timestamp: '2026-08-14 10:00:00' } }));

    await getLatestPositionsByIdentBulk(createContext(client as never), ['a']);

    // argMax per column, by message time: a column the newest message left out
    // is NULL, which is how a missing reading stays missing.
    for (const column of [
      'lat',
      'fuel_level',
      'mileage',
      'altitude',
      'satellites',
      'hdop',
      'gsm_signal',
      'battery_voltage',
      'external_voltage',
    ]) {
      expect(calls[0].query).toContain(`argMax(${column}, timestamp) AS ${column}`);
    }
    expect(calls[0].query).not.toContain('NULL AS');
  });

  it('asks nothing at all for an empty fleet', async () => {
    const { client, calls } = clientReturning({});

    const result = await getLatestPositionsByIdentBulk(createContext(client as never), []);

    expect(result.size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
