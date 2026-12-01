# fleet-telematics-sdk

Typed TypeScript client for the [fleet-telematics-engine](../../apps/server) HTTP API v1.

Zero runtime dependencies: it uses the global `fetch`, `crypto.subtle` and `ReadableStream`, so it runs on
Node 20+, Bun, Deno, Cloudflare Workers and modern browsers.

## Install

```sh
npm install fleet-telematics-sdk
```

The package is not published yet; inside this workspace use `workspace:*`.

## Usage

```ts
import { createEngineClient } from 'fleet-telematics-sdk';

const admin = createEngineClient({
  baseUrl: 'http://localhost:8080',
  apiKey: process.env.ENGINE_ADMIN_TOKEN!,
});
const tenant = await admin.createTenant('Acme Logistics'); // tenant.apiKey is shown once

const engine = createEngineClient({ baseUrl: 'http://localhost:8080', apiKey: tenant.apiKey });
await engine.putDevice('356307042441013', { label: 'Truck 12' });

const result = await engine.sendPositions(
  [
    {
      ident: '356307042441013',
      occurredAt: '2026-01-15T08:00:00Z',
      lat: 59.33,
      lon: 18.06,
      speedKmh: 42,
      ignition: true,
    },
  ],
  { idempotencyKey: 'batch-2026-01-15-0800' }
);
console.log(result.accepted, result.unmatched);

for await (const trip of engine.iterateIntervals({ kind: 'trip' })) {
  console.log(trip.begin, trip.end, trip.metrics);
}
```

## API

| Group                 | Methods                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------- |
| Tenants (admin token) | `createTenant`, `listTenants`, `deleteTenant`                                                 |
| Devices               | `putDevice`, `listDevices`, `getDevice`, `deleteDevice`                                       |
| Geofences             | `putGeofence`, `listGeofences`, `deleteGeofence`                                              |
| Ingest                | `sendPositions(positions, { idempotencyKey? })`                                               |
| Read                  | `latestPosition`, `track`, `stats`, `messages`, `intervals`, `events`                         |
| Paging                | `iterateMessages`, `iterateIntervals`, `iterateEvents` (async iterators over every page)      |
| Webhooks              | `putWebhook`, `listWebhooks`, `deleteWebhook`, `verifyWebhookSignature(body, header, secret)` |
| Live                  | `stream({ signal })`, an async iterator over Server-Sent Events                               |
| Other                 | `profileDefaults`                                                                             |

Non-2xx answers throw `EngineApiError` with the HTTP status and the engine's error body. Request and response
types are exported from the package root.

### Verifying a webhook

```ts
import { verifyWebhookSignature } from 'fleet-telematics-sdk';

// rawBody is the request body exactly as received, before JSON parsing.
const ok = await verifyWebhookSignature(rawBody, request.headers['fleet-engine-signature'], secret);
```

## Licence

Apache-2.0, copyright 2026 Asset Track.
