import { describe, expect, it } from 'vitest';
import type { SqlClient } from '../ports.js';
import { empty, join, raw, run, sql } from '../postgres/sql.js';

function recorder() {
  const calls: { text: string; params: unknown[] }[] = [];
  const client: SqlClient = {
    async query<T>(text: string, params: unknown[]) {
      calls.push({ text, params });
      return [] as T[];
    },
  };
  return { client, calls };
}

describe('postgres sql builder', () => {
  it('turns values into numbered parameters', async () => {
    const { client, calls } = recorder();
    await run(client, sql`SELECT * FROM t WHERE a = ${1} AND b = ${'x'}`);
    expect(calls[0]).toEqual({ text: 'SELECT * FROM t WHERE a = $1 AND b = $2', params: [1, 'x'] });
  });

  it('splices nested fragments and keeps numbering across them', async () => {
    const { client, calls } = recorder();
    const cond = sql`b = ${2}`;
    await run(client, sql`SELECT ${raw('a')} FROM t WHERE x = ${1} AND ${cond} ${empty}`);
    expect(calls[0].text).toBe('SELECT a FROM t WHERE x = $1 AND b = $2 ');
    expect(calls[0].params).toEqual([1, 2]);
  });

  it('joins values and fragments with a separator', async () => {
    const { client, calls } = recorder();
    await run(
      client,
      sql`IN (${join([1, 2, 3])}) OR ${join([sql`a = ${4}`, sql`b = ${5}`], ' AND ')}`
    );
    expect(calls[0].text).toBe('IN ($1,$2,$3) OR a = $4 AND b = $5');
    expect(calls[0].params).toEqual([1, 2, 3, 4, 5]);
  });
});
