import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createEngineClient, EngineApiError, verifyWebhookSignature } from '../index.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(answers: Array<Response | (() => Response)>) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    return typeof next === 'function' ? next() : next;
  }) as typeof fetch;
  return { calls, impl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('createEngineClient', () => {
  it('sends the bearer key and a JSON body, with a trailing slash in baseUrl tolerated', async () => {
    const { calls, impl } = fakeFetch([
      json({ accepted: 1, unmatched: [], intervals: 0, events: 0 }),
    ]);
    const client = createEngineClient({ baseUrl: 'http://engine/', apiKey: 'k1', fetch: impl });
    const position = { ident: 'a', occurredAt: '2026-01-01T00:00:00Z', lat: 1, lon: 2 };
    await client.sendPositions([position], { idempotencyKey: 'batch-1' });
    expect(calls[0]).toMatchObject({
      url: 'http://engine/v1/positions',
      method: 'POST',
      headers: { authorization: 'Bearer k1', 'idempotency-key': 'batch-1' },
      body: { positions: [position] },
    });
  });

  it('encodes idents in the path and dates in the query', async () => {
    const { calls, impl } = fakeFetch([json({ items: [] })]);
    const client = createEngineClient({ baseUrl: 'http://e', apiKey: 'k', fetch: impl });
    await client.track('a/b', { from: new Date('2026-01-01T00:00:00Z') });
    expect(calls[0]?.url).toBe('http://e/v1/devices/a%2Fb/track?from=2026-01-01T00%3A00%3A00.000Z');
  });

  it('throws EngineApiError with the code of the error body', async () => {
    const { impl } = fakeFetch([
      json({ error: { code: 'not_found', message: 'no such device' } }, 404),
    ]);
    const client = createEngineClient({ baseUrl: 'http://e', apiKey: 'k', fetch: impl });
    const error = await client.getDevice('x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineApiError);
    expect(error).toMatchObject({ status: 404, code: 'not_found', message: 'no such device' });
  });

  it('iterates every page of a cursor-paged list and stops on a null cursor', async () => {
    const page = (ids: string[], nextCursor: string | null) =>
      json({ items: ids.map((id) => ({ id })), nextCursor });
    const { calls, impl } = fakeFetch([page(['1', '2'], 'c1'), page(['3'], null)]);
    const client = createEngineClient({ baseUrl: 'http://e', apiKey: 'k', fetch: impl });
    const seen: string[] = [];
    for await (const interval of client.iterateIntervals({ kind: 'trip' })) seen.push(interval.id);
    expect(seen).toEqual(['1', '2', '3']);
    expect(calls.map((c) => c.url)).toEqual([
      'http://e/v1/intervals?kind=trip',
      'http://e/v1/intervals?kind=trip&cursor=c1',
    ]);
  });
});

describe('verifyWebhookSignature', () => {
  const secret = 's3cret';
  const body = '{"type":"event"}';
  const header = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  it('accepts the signature of the exact body', async () => {
    expect(await verifyWebhookSignature(body, header, secret)).toBe(true);
    expect(await verifyWebhookSignature(new TextEncoder().encode(body), header, secret)).toBe(true);
  });

  it('rejects a changed body, a wrong secret and malformed headers', async () => {
    expect(await verifyWebhookSignature(`${body} `, header, secret)).toBe(false);
    expect(await verifyWebhookSignature(body, header, 'other')).toBe(false);
    expect(await verifyWebhookSignature(body, header.replace('sha256=', ''), secret)).toBe(false);
    expect(await verifyWebhookSignature(body, 'sha256=zz', secret)).toBe(false);
    expect(await verifyWebhookSignature(body, null, secret)).toBe(false);
  });
});
