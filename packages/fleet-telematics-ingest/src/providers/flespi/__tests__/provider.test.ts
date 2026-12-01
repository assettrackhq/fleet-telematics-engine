import { describe, expect, it } from 'vitest';
import { FlespiProvider } from '../index.js';
import { extractFlespiDeviceKey } from '../normalizer.js';
import { parseFlespiPayload } from '../parser.js';

describe('parseFlespiPayload', () => {
  it('accepts a bare array of messages', () => {
    const body = [{ ident: 'a', timestamp: 1 }];
    expect(parseFlespiPayload(body)).toEqual(body);
  });

  it('accepts the { messages: [...] } envelope', () => {
    const messages = [{ ident: 'a' }, { ident: 'b' }];
    expect(parseFlespiPayload({ messages })).toEqual(messages);
  });

  it('accepts an empty batch (a valid no-op delivery)', () => {
    expect(parseFlespiPayload([])).toEqual([]);
    expect(parseFlespiPayload({ messages: [] })).toEqual([]);
  });

  it('returns null for shapes it cannot recognise', () => {
    for (const bad of [null, undefined, 'string', 42, { other: [] }, [1, 2, 3], [null]]) {
      expect(parseFlespiPayload(bad)).toBeNull();
    }
  });
});

describe('extractFlespiDeviceKey', () => {
  it('stringifies the numeric device.id Flespi sends', () => {
    expect(extractFlespiDeviceKey({ 'device.id': 12345 })).toEqual({
      providerDeviceId: '12345',
      ident: undefined,
    });
  });

  it('carries the ident through as-is', () => {
    expect(extractFlespiDeviceKey({ ident: '350424060000001' })).toEqual({
      providerDeviceId: undefined,
      ident: '350424060000001',
    });
  });

  it('returns both when the message carries both', () => {
    expect(extractFlespiDeviceKey({ 'device.id': 7, ident: 'abc' })).toEqual({
      providerDeviceId: '7',
      ident: 'abc',
    });
  });

  it('treats device.id 0 as present, not missing', () => {
    // A falsy-check instead of a null-check would drop this device entirely.
    expect(extractFlespiDeviceKey({ 'device.id': 0 }).providerDeviceId).toBe('0');
  });

  it('ignores a non-string ident rather than coercing it', () => {
    expect(extractFlespiDeviceKey({ ident: 12345 }).ident).toBeUndefined();
  });

  it('returns an empty key for a message with neither field', () => {
    expect(extractFlespiDeviceKey({ 'position.latitude': 59.3 })).toEqual({
      providerDeviceId: undefined,
      ident: undefined,
    });
  });
});

describe('FlespiProvider', () => {
  it('exposes the id used in the webhook URL', () => {
    const provider = new FlespiProvider(() => ({
      allowUnauthenticatedIngest: false,
      allowIpBypass: false,
    }));
    expect(provider.id).toBe('flespi');
    expect(provider.name).toBe('Flespi');
  });

  it('delegates payload parsing to the parser', () => {
    const provider = new FlespiProvider(() => ({
      allowUnauthenticatedIngest: false,
      allowIpBypass: false,
    }));
    expect(provider.parsePayload({ messages: [{ ident: 'x' }] })).toEqual([{ ident: 'x' }]);
    expect(provider.parsePayload('nope')).toBeNull();
  });

  it('delegates device-key extraction to the normalizer', () => {
    const provider = new FlespiProvider(() => ({
      allowUnauthenticatedIngest: false,
      allowIpBypass: false,
    }));
    expect(provider.extractDeviceKey({ 'device.id': 9 })).toEqual({
      providerDeviceId: '9',
      ident: undefined,
    });
  });
});
