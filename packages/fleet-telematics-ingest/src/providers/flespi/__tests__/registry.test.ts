import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkToken, FlespiRegistryError, listChannels, listDevices } from '../registry.js';

/**
 * The registry is what makes a pool possible: the old unclaimed-device view was
 * derived from telemetry that had arrived, so a box registered and never
 * connected — exactly the one about to be handed to a customer — was invisible.
 * These pin the two things that can go wrong quietly: where the identifier is
 * read from, and what a 401 turns into.
 */

const TOKEN = 'FlespiToken_test';
const BASE_URL = 'https://flespi.test';

function respond(status: number, body: unknown) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      })
  );
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('listChannels', () => {
  it('reads the channel list and sends the token as Flespi wants it', async () => {
    const fetchMock = respond(200, {
      result: [{ id: 101, name: 'Teltonika', protocol_name: 'teltonika' }],
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const channels = await listChannels(TOKEN, BASE_URL);

    expect(channels).toEqual([
      { providerChannelId: '101', name: 'Teltonika', protocolName: 'teltonika' },
    ]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/gw/channels/all`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`FlespiToken ${TOKEN}`);
  });

  it('marks a rejected token as an auth failure, with Flespi’s own reason', async () => {
    globalThis.fetch = respond(401, {
      errors: [{ code: 201, reason: 'Invalid token' }],
    }) as unknown as typeof fetch;

    await expect(listChannels(TOKEN, BASE_URL)).rejects.toMatchObject({
      name: 'FlespiRegistryError',
      message: 'Invalid token',
      isAuthFailure: true,
    });
  });

  it('does not call a server error an auth failure', async () => {
    globalThis.fetch = respond(500, {}) as unknown as typeof fetch;
    await expect(listChannels(TOKEN, BASE_URL)).rejects.toMatchObject({ isAuthFailure: false });
  });

  it('survives an answer with no result array', async () => {
    globalThis.fetch = respond(200, { nothing: true }) as unknown as typeof fetch;
    expect(await listChannels(TOKEN, BASE_URL)).toEqual([]);
  });
});

describe('listDevices', () => {
  it('takes the ident from the device configuration', async () => {
    globalThis.fetch = respond(200, {
      result: [
        {
          id: 55,
          name: 'Truck 14',
          channel_id: 101,
          device_type_name: 'fmb920',
          configuration: { ident: '358480081234567', phone: '+46700000000' },
        },
      ],
    }) as unknown as typeof fetch;

    expect(await listDevices(TOKEN, BASE_URL)).toEqual([
      {
        providerDeviceId: '55',
        providerChannelId: '101',
        name: 'Truck 14',
        ident: '358480081234567',
        deviceTypeName: 'fmb920',
        phone: '+46700000000',
        configuration: { ident: '358480081234567', phone: '+46700000000' },
      },
    ]);
  });

  it('falls back to the gateway’s own ident field', async () => {
    globalThis.fetch = respond(200, {
      result: [{ id: 56, name: 'Trailer 2', device_ident: '111222333444555' }],
    }) as unknown as typeof fetch;

    const [device] = await listDevices(TOKEN, BASE_URL);
    expect(device.ident).toBe('111222333444555');
    expect(device.configuration).toBeNull();
  });

  it('reports no ident for a device that has never connected', async () => {
    globalThis.fetch = respond(200, {
      result: [{ id: 57, name: 'Spare', configuration: {} }],
    }) as unknown as typeof fetch;

    const [device] = await listDevices(TOKEN, BASE_URL);
    // Allocation refuses this one: telemetry could not be matched to it.
    expect(device.ident).toBeNull();
    expect(device.providerChannelId).toBeNull();
  });

  it('skips a row with no id rather than inventing one', async () => {
    globalThis.fetch = respond(200, { result: [{ name: 'Nameless' }] }) as unknown as typeof fetch;
    expect(await listDevices(TOKEN, BASE_URL)).toEqual([]);
  });
});

describe('checkToken', () => {
  beforeEach(() => {
    globalThis.fetch = respond(200, { result: [] }) as unknown as typeof fetch;
  });

  it('is ok when the channel list comes back', async () => {
    expect(await checkToken(TOKEN, BASE_URL)).toEqual({ ok: true });
  });

  it('returns the reason instead of throwing, because it is a report', async () => {
    globalThis.fetch = respond(403, {
      errors: [{ reason: 'Token has no rights' }],
    }) as unknown as typeof fetch;

    expect(await checkToken(TOKEN, BASE_URL)).toEqual({ ok: false, error: 'Token has no rights' });
  });

  it('reports an unreachable host as a failure, not a crash', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('getaddrinfo ENOTFOUND flespi.io');
    }) as unknown as typeof fetch;

    const result = await checkToken(TOKEN, BASE_URL);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ error: expect.stringContaining('Could not reach Flespi') });
  });
});

describe('FlespiRegistryError', () => {
  it('is not an auth failure unless marked as one', () => {
    expect(new FlespiRegistryError('nope').isAuthFailure).toBe(false);
  });
});
