import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FlespiEnv } from '../../env.js';
import type { IngestRequest } from '../../types.js';
import { verifyHmacSignature, verifyFlespiAuth as verifyWithEnv } from '../auth.js';

const SECRET = 'test-secret-value';

const TOUCHED = [
  'NODE_ENV',
  'ALLOW_UNAUTHENTICATED_INGEST',
  'ALLOW_FLESPI_IP_BYPASS',
  'FLESPI_WEBHOOK_SECRET',
  'FLESPI_TRUSTED_IPS',
];
const original: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of TOUCHED) original[key] = process.env[key];
  for (const key of TOUCHED) delete process.env[key];
});

afterEach(() => {
  for (const key of TOUCHED) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

/** What a host reads from its environment, kept here so each test can flip it. */
function envFromProcess(): FlespiEnv {
  return {
    allowUnauthenticatedIngest: process.env.ALLOW_UNAUTHENTICATED_INGEST === 'true',
    allowIpBypass: process.env.ALLOW_FLESPI_IP_BYPASS === 'true',
    trustedIps: process.env.FLESPI_TRUSTED_IPS ?? '185.213.2.0/24',
    webhookSecret: process.env.FLESPI_WEBHOOK_SECRET,
  };
}

function verifyFlespiAuth(request: IngestRequest, secret?: string) {
  return verifyWithEnv(request, envFromProcess(), secret);
}

/** Minimal request stand-in covering only what the auth path reads. */
function makeRequest(opts: {
  headers?: Record<string, string>;
  ip?: string;
  rawBody?: string;
}): IngestRequest {
  return {
    headers: opts.headers ?? {},
    ip: opts.ip ?? '203.0.113.9',
    rawBody: opts.rawBody,
  };
}

function sign(body: string, secret = SECRET): string {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

describe('verifyHmacSignature', () => {
  it('accepts a correct signature and rejects a tampered body', () => {
    const body = '{"a":1}';
    expect(verifyHmacSignature(body, sign(body), SECRET)).toBe(true);
    expect(verifyHmacSignature('{"a":2}', sign(body), SECRET)).toBe(false);
  });

  it('rejects a signature made with a different secret', () => {
    const body = '{"a":1}';
    expect(verifyHmacSignature(body, sign(body, 'other'), SECRET)).toBe(false);
  });

  it('rejects non-hex and odd-length input instead of truncating it', () => {
    // Buffer.from('zz','hex') yields an empty buffer; without an explicit guard
    // a garbage signature would be compared as a zero-length buffer.
    const body = '{"a":1}';
    expect(verifyHmacSignature(body, 'zzzz', SECRET)).toBe(false);
    expect(verifyHmacSignature(body, 'abc', SECRET)).toBe(false);
    expect(verifyHmacSignature(body, '', SECRET)).toBe(false);
  });

  it('rejects a correctly-prefixed but truncated signature', () => {
    const body = '{"a":1}';
    expect(verifyHmacSignature(body, sign(body).slice(0, 32), SECRET)).toBe(false);
  });
});

describe('verifyFlespiAuth — fails closed', () => {
  it('rejects a request with no authentication header', () => {
    process.env.FLESPI_WEBHOOK_SECRET = SECRET;
    expect(verifyFlespiAuth(makeRequest({}))).toEqual({
      code: 401,
      body: { success: false, error: 'Missing authentication header' },
    });
  });

  it('rejects when no secret is configured, in dev as well as production', () => {
    for (const env of ['development', 'production']) {
      process.env.NODE_ENV = env;
      const result = verifyFlespiAuth(makeRequest({ headers: { 'x-webhook-secret': SECRET } }));
      expect(result?.code).toBe(500);
    }
  });
});

describe('verifyFlespiAuth — HMAC signature', () => {
  beforeEach(() => {
    process.env.FLESPI_WEBHOOK_SECRET = SECRET;
  });

  it('accepts a valid signature over the raw body', () => {
    const rawBody = '[{"ident":"abc"}]';
    const request = makeRequest({ headers: { 'x-flespi-signature': sign(rawBody) }, rawBody });
    expect(verifyFlespiAuth(request)).toBeNull();
  });

  it('rejects an invalid signature', () => {
    const rawBody = '[{"ident":"abc"}]';
    const request = makeRequest({ headers: { 'x-flespi-signature': sign('other') }, rawBody });
    expect(verifyFlespiAuth(request)?.code).toBe(401);
  });

  it('errors rather than passing when the raw body is unavailable', () => {
    const request = makeRequest({ headers: { 'x-flespi-signature': sign('x') } });
    expect(verifyFlespiAuth(request)?.code).toBe(500);
  });

  it('does not fall through to the secret header when a signature is present', () => {
    const rawBody = '[]';
    const request = makeRequest({
      headers: { 'x-flespi-signature': 'deadbeef', 'x-webhook-secret': SECRET },
      rawBody,
    });
    expect(verifyFlespiAuth(request)?.code).toBe(401);
  });

  it('honours an explicitly passed secret over the env one', () => {
    const rawBody = '[]';
    const request = makeRequest({
      headers: { 'x-flespi-signature': sign(rawBody, 'per-vehicle') },
      rawBody,
    });
    expect(verifyFlespiAuth(request, 'per-vehicle')).toBeNull();
  });
});

describe('verifyFlespiAuth — shared secret header', () => {
  beforeEach(() => {
    process.env.FLESPI_WEBHOOK_SECRET = SECRET;
  });

  it('accepts the matching secret and rejects a wrong one', () => {
    expect(verifyFlespiAuth(makeRequest({ headers: { 'x-webhook-secret': SECRET } }))).toBeNull();
    expect(verifyFlespiAuth(makeRequest({ headers: { 'x-webhook-secret': 'nope' } }))?.code).toBe(
      401
    );
  });

  it('rejects a prefix of the real secret (length mismatch must not throw)', () => {
    const request = makeRequest({ headers: { 'x-webhook-secret': SECRET.slice(0, 5) } });
    expect(verifyFlespiAuth(request)?.code).toBe(401);
  });
});

describe('verifyFlespiAuth — IP allow-list', () => {
  beforeEach(() => {
    process.env.FLESPI_WEBHOOK_SECRET = SECRET;
  });

  it('is ignored unless explicitly enabled', () => {
    const request = makeRequest({ ip: '185.213.2.7' });
    expect(verifyFlespiAuth(request)?.code).toBe(401);
  });

  it('accepts an address inside the default range once enabled', () => {
    process.env.ALLOW_FLESPI_IP_BYPASS = 'true';
    expect(verifyFlespiAuth(makeRequest({ ip: '185.213.2.7' }))).toBeNull();
  });

  it('still rejects an address outside the range', () => {
    process.env.ALLOW_FLESPI_IP_BYPASS = 'true';
    expect(verifyFlespiAuth(makeRequest({ ip: '185.213.20.1' }))?.code).toBe(401);
  });

  it('honours a custom FLESPI_TRUSTED_IPS list', () => {
    process.env.ALLOW_FLESPI_IP_BYPASS = 'true';
    process.env.FLESPI_TRUSTED_IPS = '10.1.0.0/16';
    expect(verifyFlespiAuth(makeRequest({ ip: '10.1.2.3' }))).toBeNull();
    // The built-in default no longer applies once overridden.
    expect(verifyFlespiAuth(makeRequest({ ip: '185.213.2.7' }))?.code).toBe(401);
  });
});

describe('verifyFlespiAuth — ALLOW_UNAUTHENTICATED_INGEST', () => {
  it('bypasses auth outside production', () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_UNAUTHENTICATED_INGEST = 'true';
    expect(verifyFlespiAuth(makeRequest({}))).toBeNull();
  });
});
