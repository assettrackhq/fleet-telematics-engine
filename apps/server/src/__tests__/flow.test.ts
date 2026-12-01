// The main flow end to end against a real Postgres: tenant, device, positions, trip, webhook, idempotency.
// Needs TEST_DATABASE_URL (a server URL whose user may create databases); skipped without it.

import { randomUUID } from 'node:crypto';
import { createServer as createHttpServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createEngineClient, type Position, verifyWebhookSignature } from 'fleet-telematics-sdk';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createServer, type Server } from '../server.js';

const adminUrl = process.env.TEST_DATABASE_URL;
const ADMIN_TOKEN = 'test-admin-token';
const WEBHOOK_SECRET = 'webhook-secret';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createHttpServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

const text = (request: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk;
    });
    request.on('end', () => resolve(body));
  });

/** Twelve minutes of driving at 50 km/h, then the ignition goes off and the vehicle stays put. */
function tripPositions(ident: string): Position[] {
  const start = Date.parse('2026-01-01T10:00:00Z');
  const driving = Array.from({ length: 12 }, (_, i) => ({
    ident,
    occurredAt: new Date(start + i * 60_000).toISOString(),
    lat: 52 + i * 0.0075,
    lon: 13,
    speedKmh: 50,
    ignition: true,
  }));
  const parked = Array.from({ length: 4 }, (_, i) => ({
    ident,
    occurredAt: new Date(start + (12 + i * 5) * 60_000).toISOString(),
    lat: 52.0825,
    lon: 13,
    speedKmh: 0,
    ignition: false,
  }));
  return [...driving, ...parked];
}

describe.skipIf(!adminUrl)('engine flow', () => {
  const dbName = `fte_test_${randomUUID().slice(0, 8)}`;
  const deliveries: { headers: IncomingMessage['headers']; body: string }[] = [];
  let server: Server;
  let receiver: ReturnType<typeof createHttpServer>;
  let baseUrl = '';
  let apiKey = '';

  beforeAll(async () => {
    const admin = postgres(adminUrl as string, { max: 1 });
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    await admin.end();

    receiver = createHttpServer(async (request, response) => {
      deliveries.push({ headers: request.headers, body: await text(request) });
      response.end('ok');
    });
    await new Promise<void>((resolve) => receiver.listen(0, resolve));

    const port = await freePort();
    const url = new URL(adminUrl as string);
    url.pathname = `/${dbName}`;
    server = await createServer(
      loadConfig({
        DATABASE_URL: url.toString(),
        ENGINE_ADMIN_TOKEN: ADMIN_TOKEN,
        PORT: String(port),
        HOST: '127.0.0.1',
        LOG_LEVEL: process.env.TEST_LOG ?? 'silent',
        WEBHOOK_POLL_SECONDS: '1',
      })
    );
    await server.start();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server?.stop();
    await new Promise((resolve) => receiver?.close(resolve));
    const admin = postgres(adminUrl as string, { max: 1 });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  it('turns positions into a trip, delivers it signed, and ignores a replayed batch', async () => {
    const created = await createEngineClient({ baseUrl, apiKey: ADMIN_TOKEN }).createTenant('Acme');
    apiKey = created.apiKey;
    const engine = createEngineClient({ baseUrl, apiKey });

    await engine.putDevice('TRK-1', { label: 'Truck 1' });
    const address = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
    await engine.putWebhook('hook', { url: address, secret: WEBHOOK_SECRET, kinds: ['trip'] });

    const streamed = new AbortController();
    const live = (async () => {
      for await (const message of engine.stream({ signal: streamed.signal })) return message;
    })();
    await new Promise((r) => setTimeout(r, 300));

    const headers = {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      'idempotency-key': 'batch-1',
    };
    const body = JSON.stringify({
      positions: [...tripPositions('TRK-1'), ...tripPositions('GHOST')],
    });
    const first = await (
      await fetch(`${baseUrl}/v1/positions`, { method: 'POST', headers, body })
    ).json();
    const replay = await (
      await fetch(`${baseUrl}/v1/positions`, { method: 'POST', headers, body })
    ).json();

    expect(first).toMatchObject({ accepted: 16, unmatched: ['GHOST'], intervals: 1 });
    expect(replay).toEqual(first);
    expect(await live).toMatchObject({ event: 'position', data: { ident: 'TRK-1' } });
    streamed.abort();

    // A provider webhook without the tenant's secret is refused before anything is parsed.
    const refused = await fetch(`${baseUrl}/v1/ingest/${created.id}/traccar`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(refused.status).toBeGreaterThanOrEqual(401);
    expect(refused.status).toBeLessThanOrEqual(403);

    const trips: unknown[] = [];
    for await (const interval of engine.iterateIntervals({
      kind: 'trip',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
    })) {
      trips.push(interval);
    }
    expect(trips).toHaveLength(1);

    const deadline = Date.now() + 10_000;
    while (deliveries.length === 0 && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 200));
    expect(deliveries).toHaveLength(1);
    const [delivery] = deliveries;
    expect(
      await verifyWebhookSignature(
        delivery?.body ?? '',
        delivery?.headers['fleet-engine-signature'] as string,
        WEBHOOK_SECRET
      )
    ).toBe(true);
    expect(JSON.parse(delivery?.body ?? '{}')).toMatchObject({
      type: 'interval',
      data: { kind: 'trip' },
    });
  });
});
