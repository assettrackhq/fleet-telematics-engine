# fleet-telematics-engine

**Open source telematics engine and self-hosted GPS tracking backend.** Send it raw GPS positions
from any tracker (Teltonika, Queclink, Concox and others, through flespi, Traccar or your own
gateway). It returns trips, idle time, speeding, harsh driving, fuel refuels and fuel theft,
geofence entries and exits, and driver behaviour scores, through a REST API, webhooks and a live
event stream.

It is headless: there is no map and no dashboard, only the engine behind them. Use it as the
backend of your own fleet management software, or embed its library in an existing platform.

- **Self-hosted GPS tracking server.** One Docker image plus Postgres, with ClickHouse optional
  for high-volume telemetry. Multi-tenant from the start.
- **Fleet telematics API.** REST for devices, geofences, positions, trips and events. HMAC-signed
  webhooks with retries. Server-Sent Events for live positions.
- **Trip detection.** Ignition, movement and stop logic with configurable thresholds per device.
- **Fuel theft and drain detection.** Refuels and drains from fuel level sensors, with
  calibration tables.
- **Driver behaviour scoring.** Speeding, harsh braking, harsh acceleration, harsh cornering and
  idling roll up into an eco driving score.
- **Geofencing engine.** Circle and polygon zones, with entry, exit and dwell time.
- **Typed SDK.** `fleet-telematics-sdk` for TypeScript and JavaScript, built on `fetch` only.

## Traccar or flespi alternative?

Partly, and it pays to know which part.

- [Traccar](https://www.traccar.org) is a GPS tracking server with its own device protocols and
  web UI. This engine does not decode raw device protocols. Put Traccar or flespi in front of it
  and send their positions here, or post positions from your own gateway.
- [flespi](https://flespi.com) is a hosted telematics backend. This engine covers the analytics
  layer you would otherwise build on top of flespi, and you run it yourself.
- If you want a complete open source fleet management platform with a UI, see
  [Routly](https://github.com/assettrackhq/routly). It runs on this library.

## How it fits

```
 trackers ──> flespi / Traccar / your gateway
                      │  webhook or POST /v1/positions
                      v
           ┌──────────────────────────────┐
           │  fleet-telematics-engine     │      Postgres (state, registry)
           │  ingest -> sensors ->        │ ───> Postgres or ClickHouse
           │  calculators -> intervals    │      (raw telemetry)
           └──────────────────────────────┘
                      │  REST, webhooks, SSE
                      v
              your app (via fleet-telematics-sdk)
```

There are two ways to use it:

1. **As a service.** Run `apps/server` and talk to it over HTTP. Your application keeps users,
   vehicles, drivers and the UI, and the engine knows only tenants and device idents.
2. **Embedded.** Depend on the `fleet-telematics-engine` library and implement its ports (profiles, geofences, state,
   interval sink) with your own database. Routly works this way.

## Quick start

You need Docker.

```bash
git clone https://github.com/assettrackhq/fleet-telematics-engine.git
cd fleet-telematics-engine
ENGINE_ADMIN_TOKEN=$(openssl rand -hex 24) docker compose up -d
```

Create a tenant with the admin token. The answer includes the tenant's API key, shown only once.

```bash
curl -s -X POST localhost:8080/v1/tenants \
  -H "Authorization: Bearer $ENGINE_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"name":"demo"}'
```

Register a device, send two positions, and read the result:

```bash
KEY=...   # apiKey from the previous answer
curl -s -X PUT localhost:8080/v1/devices/356307042441013 \
  -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"label":"Van 12"}'

curl -s -X POST localhost:8080/v1/positions \
  -H "Authorization: Bearer $KEY" -H 'content-type: application/json' \
  -H 'Idempotency-Key: batch-1' \
  -d '{"positions":[
    {"ident":"356307042441013","occurredAt":"2026-12-01T08:00:00Z","lat":59.3293,"lon":18.0686,"speedKmh":0,"ignition":true},
    {"ident":"356307042441013","occurredAt":"2026-12-01T08:05:00Z","lat":59.3350,"lon":18.0800,"speedKmh":42,"ignition":true}
  ]}'

curl -s "localhost:8080/v1/intervals?ident=356307042441013&kind=trip" -H "Authorization: Bearer $KEY"
```

For ClickHouse as telemetry storage, run
`TELEMETRY_BACKEND=clickhouse docker compose --profile clickhouse up -d`.

## SDK

```ts
import { createEngineClient, verifyWebhookSignature } from 'fleet-telematics-sdk';

const engine = createEngineClient({
  baseUrl: 'http://localhost:8080',
  apiKey: process.env.ENGINE_KEY!,
});

await engine.putDevice('356307042441013', { label: 'Van 12' });
await engine.putGeofence('depot', { type: 'circle', lat: 59.3293, lon: 18.0686, radiusM: 150 });

await engine.sendPositions(positions, { idempotencyKey: batchId });

for await (const trip of engine.iterateIntervals({ ident: '356307042441013', kind: 'trip' })) {
  console.log(trip);
}

for await (const message of engine.stream()) {
  // position, interval and event messages for the tenant's devices
}

// In your webhook handler, with the raw request body:
const ok = await verifyWebhookSignature(rawBody, req.headers['fleet-engine-signature'], secret);
```

The full HTTP API is in [docs/api.md](docs/api.md).

## Configuration

| Variable                                     | Default            | Meaning                                                    |
| -------------------------------------------- | ------------------ | ---------------------------------------------------------- |
| `DATABASE_URL`                               | required           | Postgres connection string                                 |
| `ENGINE_ADMIN_TOKEN`                         | required           | Bearer token for tenant management, at least 16 characters |
| `PORT`, `HOST`                               | `8080`, `0.0.0.0`  | Listen address                                             |
| `LOG_LEVEL`                                  | `info`             | `fatal` … `trace`, or `silent`                             |
| `TELEMETRY_BACKEND`                          | `postgres`         | `postgres` or `clickhouse`                                 |
| `CLICKHOUSE_URL`                             |                    | Required when the backend is `clickhouse`                  |
| `CLICKHOUSE_DATABASE`                        | `fleet_telematics` |                                                            |
| `CLICKHOUSE_USERNAME`, `CLICKHOUSE_PASSWORD` |                    |                                                            |
| `CLICKHOUSE_TTL_DAYS`                        | `90`               | Retention of raw telemetry                                 |
| `SWEEP_INTERVAL_SECONDS`                     | `300`              | How often open intervals of silent devices are closed      |
| `CONNECTIVITY_INTERVAL_SECONDS`              | `60`               | How often devices are checked for going offline            |
| `WEBHOOK_POLL_SECONDS`                       | `2`                | How often pending webhook deliveries are sent              |
| `STREAM_KEEPALIVE_SECONDS`                   | `25`               | Keep-alive on idle SSE connections                         |

## Packages

| Package                                                       | Licence    | What it does                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`fleet-telematics-engine`](packages/fleet-telematics-engine) | Apache-2.0 | The library: ingest adapters (flespi, Traccar, generic), sensor mapping and calibration, trip detection, idle, speeding, harsh driving, fuel, geofences, scoring, and telemetry storage on Postgres or ClickHouse. No I/O of its own; everything goes through ports. |
| [`fleet-telematics-sdk`](packages/fleet-telematics-sdk)       | Apache-2.0 | Typed HTTP client, webhook signature check, SSE reader                                                                                                                                                                                                               |
| [`apps/server`](apps/server)                                  | AGPL-3.0   | The standalone service, shipped as a Docker image                                                                                                                                                                                                                    |

The library and the SDK are Apache-2.0, so they can go into closed products. The server is AGPL-3.0: if
you modify it and offer it over a network, publish your changes. Calling an unmodified server
from proprietary code is fine.

## Development

You need Node 26 and pnpm 9.

```bash
pnpm install
pnpm build
pnpm type-check && pnpm lint && pnpm test
```

The server integration test runs only when `TEST_DATABASE_URL` points at a Postgres database. Start one
with `docker compose up -d postgres`.

## Contributing

Issues and pull requests are welcome. Before you open one:

- keep each change focused, and add a test when it changes behaviour;
- make `pnpm type-check`, `pnpm lint` and `pnpm test` pass;
- start commit subjects with `feat:`, `fix:`, `refactor:`, `docs:`, `chore:` or `test:`.

Report security issues privately through
[GitHub security advisories](https://github.com/assettrackhq/fleet-telematics-engine/security/advisories/new),
not public issues.

## Licence

The library and the SDK in `packages/` are under [Apache-2.0](packages/fleet-telematics-engine/LICENSE).
The server in `apps/server` and the repository as a whole are under [AGPL-3.0](LICENSE).
