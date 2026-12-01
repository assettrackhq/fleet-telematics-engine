import { verifyWebhookSignature } from 'fleet-telematics-sdk';
import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from '../paging.js';
import { backoffSeconds } from '../webhooks/dispatcher.js';
import { signBody } from '../webhooks/signature.js';

describe('webhook signature', () => {
  it('is accepted by the SDK verifier and rejects a changed body or secret', async () => {
    const body = '{"type":"event"}';
    const header = signBody('s3cret-value', body);
    expect(await verifyWebhookSignature(body, header, 's3cret-value')).toBe(true);
    expect(await verifyWebhookSignature(`${body} `, header, 's3cret-value')).toBe(false);
    expect(await verifyWebhookSignature(body, header, 'other-secret')).toBe(false);
  });
});

describe('cursor', () => {
  it('round-trips and rejects garbage with a 400', () => {
    const cursor = { t: '2026-01-01T10:00:00.000Z', id: 'abc' };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    expect(decodeCursor(undefined)).toBeNull();
    expect(() => decodeCursor('not-a-cursor')).toThrow(/cursor/i);
  });
});

describe('webhook backoff', () => {
  it('doubles from the first retry and stops growing at an hour', () => {
    expect([1, 2, 3].map(backoffSeconds)).toEqual([15, 30, 60]);
    expect(backoffSeconds(30)).toBe(3600);
  });
});
