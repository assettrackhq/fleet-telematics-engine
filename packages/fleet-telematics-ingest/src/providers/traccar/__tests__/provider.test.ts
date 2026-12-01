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

  it('accepts the single { position, device } object Traccar posts', () => {
    const body = envelope();
    expect(provider.parsePayload(body)).toEqual([body]);
  });

  it('accepts an array of envelopes from a batching relay', () => {
    const body = [envelope(), envelope()];
    expect(provider.parsePayload(body)).toHaveLength(2);
  });

  it('accepts a position with no device block', () => {
    const body = { position: { latitude: 1, longitude: 2 } };
    expect(provider.parsePayload(body)).toEqual([body]);
  });

  it('rejects shapes that are not Traccar deliveries', () => {
    for (const bad of [null, undefined, 'string', 42, {}, { messages: [] }, [{ nope: 1 }]]) {
      expect(provider.parsePayload(bad)).toBeNull();
    }
  });
});

describe('extractTraccarDeviceKey', () => {
  it('keys on the IMEI in device.uniqueId', () => {
    expect(extractTraccarDeviceKey(envelope())).toEqual({ ident: '352093081452312' });
  });

  it("never returns providerDeviceId, so Traccar's row id cannot collide with another provider's device id", () => {
    expect(extractTraccarDeviceKey(envelope())).not.toHaveProperty('providerDeviceId');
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

  it('accepts a matching secret', () => {
    expect(provider.verifyAuth(request({ 'x-webhook-secret': 'right' }), 'right')).toBeNull();
  });

  it('rejects a wrong secret', () => {
    expect(provider.verifyAuth(request({ 'x-webhook-secret': 'wrong' }), 'right')).toMatchObject({
      code: 401,
    });
  });

  it('rejects a secret of a different length without throwing', () => {
    expect(
      provider.verifyAuth(request({ 'x-webhook-secret': 'short' }), 'much-longer')
    ).toMatchObject({ code: 401 });
  });

  it('rejects a request with no secret header', () => {
    expect(provider.verifyAuth(request({}), 'right')).toMatchObject({ code: 401 });
  });
});
