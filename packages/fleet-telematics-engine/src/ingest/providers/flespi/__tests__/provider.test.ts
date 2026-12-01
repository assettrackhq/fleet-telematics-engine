import { describe, expect, it } from 'vitest';
import { extractFlespiDeviceKey } from '../normalizer.js';
import { parseFlespiPayload } from '../parser.js';

describe('parseFlespiPayload', () => {
  it('accepts a bare array, the { messages } envelope and an empty batch', () => {
    const body = [{ ident: 'a', timestamp: 1 }];
    expect(parseFlespiPayload(body)).toEqual(body);
    expect(parseFlespiPayload({ messages: body })).toEqual(body);
    expect(parseFlespiPayload({ messages: [] })).toEqual([]);
  });

  it('returns null for shapes it cannot recognise', () => {
    for (const bad of [null, undefined, 'string', 42, { other: [] }, [1, 2, 3], [null]]) {
      expect(parseFlespiPayload(bad)).toBeNull();
    }
  });
});

describe('extractFlespiDeviceKey', () => {
  it('carries the ident through as-is', () => {
    expect(extractFlespiDeviceKey({ ident: '350424060000001' })).toEqual({
      providerDeviceId: undefined,
      ident: '350424060000001',
    });
  });

  it('treats device.id 0 as present, not missing', () => {
    // A falsy-check instead of a null-check would drop this device entirely.
    expect(extractFlespiDeviceKey({ 'device.id': 0 }).providerDeviceId).toBe('0');
  });

  it('ignores a non-string ident rather than coercing it', () => {
    expect(extractFlespiDeviceKey({ ident: 12345 }).ident).toBeUndefined();
  });
});
