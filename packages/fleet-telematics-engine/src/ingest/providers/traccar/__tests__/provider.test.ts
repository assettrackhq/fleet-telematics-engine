import { describe, expect, it } from 'vitest';
import type { TraccarEnv } from '../../env.js';
import type { IngestRequest } from '../../types.js';
import { TraccarProvider } from '../index.js';
import { extractTraccarDeviceKey } from '../normalizer.js';
import { envelope } from './fixtures.js';

function providerWith(env: Partial<TraccarEnv> = {}): TraccarProvider {
  return new TraccarProvider(() => ({ allowUnauthenticatedIngest: false, ...env }));
}

describe('parsePayload', () => {
  const provider = providerWith();

  it('accepts the single { position, device } object Traccar posts and an array from a relay', () => {
    const body = envelope();
    expect(provider.parsePayload(body)).toEqual([body]);
    expect(provider.parsePayload([body, body])).toHaveLength(2);
  });

  it('rejects shapes that are not Traccar deliveries', () => {
    for (const bad of [null, undefined, 'string', 42, {}, { messages: [] }, [{ nope: 1 }]]) {
      expect(provider.parsePayload(bad)).toBeNull();
    }
  });
});

describe('extractTraccarDeviceKey', () => {
  it("keys on the IMEI in device.uniqueId, never on Traccar's row id", () => {
    expect(extractTraccarDeviceKey(envelope())).toEqual({ ident: '352093081452312' });
  });

  it('returns an undefined ident when the device block is missing', () => {
    expect(extractTraccarDeviceKey({ position: {} })).toEqual({ ident: undefined });
  });
});

describe('verifyAuth', () => {
  const provider = providerWith();
  const request = (headers: Record<string, string>): IngestRequest => ({
    headers,
    ip: '203.0.113.9',
  });

  it('fails closed with 500 when no secret is configured', () => {
    expect(provider.verifyAuth(request({}))).toEqual({
      code: 500,
      body: { success: false, error: 'Webhook secret not configured' },
    });
  });

  it('accepts an unauthenticated request when the host allows it', () => {
    const open = providerWith({ allowUnauthenticatedIngest: true });
    expect(open.verifyAuth(request({}))).toBeNull();
  });

  it('accepts only the matching secret, whatever the length of a wrong one', () => {
    expect(provider.verifyAuth(request({ 'x-webhook-secret': 'right' }), 'right')).toBeNull();
    for (const headers of [
      { 'x-webhook-secret': 'short' },
      { 'x-webhook-secret': 'wrong' },
      {} as Record<string, string>,
    ]) {
      expect(provider.verifyAuth(request(headers), 'right')).toMatchObject({ code: 401 });
    }
  });
});
