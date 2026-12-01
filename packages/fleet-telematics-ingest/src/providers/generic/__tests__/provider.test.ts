import { describe, expect, it } from 'vitest';
import type { GenericEnv } from '../../env.js';
import type { IngestRequest } from '../../types.js';
import { GenericHttpProvider } from '../index.js';

/** Minimal request stand-in covering only what verifyAuth reads. */
function request(headers: Record<string, string> = {}): IngestRequest {
  return { headers, ip: '203.0.113.9' };
}

function providerWith(env: Partial<GenericEnv> = {}): GenericHttpProvider {
  return new GenericHttpProvider(() => ({ allowUnauthenticatedIngest: false, ...env }));
}

describe('GenericHttpProvider.verifyAuth', () => {
  it('fails closed with 500 when no secret is configured', () => {
    expect(providerWith().verifyAuth(request())).toEqual({
      code: 500,
      body: { success: false, error: 'Webhook secret not configured' },
    });
  });

  it('accepts an unauthenticated request when the host allows it', () => {
    expect(providerWith({ allowUnauthenticatedIngest: true }).verifyAuth(request())).toBeNull();
  });

  it('accepts the configured secret in the x-webhook-secret header', () => {
    const provider = providerWith({ webhookSecret: 'right' });
    expect(provider.verifyAuth(request({ 'x-webhook-secret': 'right' }))).toBeNull();
  });

  it('rejects a missing or wrong secret header with 401', () => {
    const provider = providerWith({ webhookSecret: 'right' });
    expect(provider.verifyAuth(request())?.code).toBe(401);
    expect(provider.verifyAuth(request({ 'x-webhook-secret': 'wrong' }))?.code).toBe(401);
  });
});
