# fleet-telematics-engine server

Self-hosted HTTP service that turns raw GPS tracker data into trips, idle periods, speeding, harsh driving,
fuel events and geofence visits. Multi-tenant, backed by PostgreSQL, with an optional ClickHouse store for
high-volume telemetry.

It wraps the [`fleet-telematics-engine`](../../packages/fleet-telematics-engine) library behind the API described in
[`docs/api.md`](../../docs/api.md). Use [`fleet-telematics-sdk`](../../packages/fleet-telematics-sdk) as the client.

## Quick start

From the repository root:

```sh
export ENGINE_ADMIN_TOKEN=$(openssl rand -hex 24)
docker compose up --build -d
```

The server listens on `http://localhost:8080`. Create a tenant, register a device, send positions, read trips:

```sh
curl -s -X POST localhost:8080/v1/tenants \
  -H "authorization: Bearer $ENGINE_ADMIN_TOKEN" -H 'content-type: application/json' \
  -d '{"name":"Acme"}'
# {"id":"...","name":"Acme","apiKey":"..."}   the key is shown once

export KEY=<apiKey from the answer>

curl -s -X PUT localhost:8080/v1/devices/356307042441013 \
  -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"label":"Truck 12"}'

curl -s -X POST localhost:8080/v1/positions \
  -H "authorization: Bearer $KEY" -H 'content-type: application/json' -H 'idempotency-key: first-batch' \
  -d '{"positions":[{"ident":"356307042441013","occurredAt":"2026-01-15T08:00:00Z","lat":59.33,"lon":18.06,"speedKmh":40,"ignition":true}]}'

curl -s "localhost:8080/v1/intervals?kind=trip" -H "authorization: Bearer $KEY"
```

To use ClickHouse for telemetry: `TELEMETRY_BACKEND=clickhouse CLICKHOUSE_URL=http://clickhouse:8123 docker compose --profile clickhouse up --build -d`.

## Running without Docker

Node 26 and PostgreSQL 15+.

```sh
pnpm install && pnpm build
DATABASE_URL=postgres://localhost/fleet ENGINE_ADMIN_TOKEN=<16+ chars> pnpm --filter fleet-telematics-server start
```

Registry migrations run on boot.

## Configuration

| Variable                                      | Default             | Meaning                                                             |
| --------------------------------------------- | ------------------- | ------------------------------------------------------------------- |
| `DATABASE_URL`                                | required            | PostgreSQL registry (tenants, devices, events, intervals, webhooks) |
| `ENGINE_ADMIN_TOKEN`                          | required, 16+ chars | Bearer token for tenant management                                  |
| `PORT` / `HOST`                               | `8080` / `0.0.0.0`  | Listen address                                                      |
| `LOG_LEVEL`                                   | `info`              | `fatal` to `trace`, or `silent`                                     |
| `TELEMETRY_BACKEND`                           | `postgres`          | `postgres` or `clickhouse`                                          |
| `CLICKHOUSE_URL`                              |                     | Required with the ClickHouse backend                                |
| `CLICKHOUSE_DATABASE`                         | `fleet_telematics`  |                                                                     |
| `CLICKHOUSE_USERNAME` / `CLICKHOUSE_PASSWORD` |                     |                                                                     |
| `CLICKHOUSE_TTL_DAYS`                         | `90`                | Retention of raw telemetry                                          |
| `SWEEP_INTERVAL_SECONDS`                      | `300`               | Closes intervals of devices that went quiet                         |
| `CONNECTIVITY_INTERVAL_SECONDS`               | `60`                | Offline detection                                                   |
| `WEBHOOK_POLL_SECONDS`                        | `2`                 | Outbox dispatcher poll                                              |
| `STREAM_KEEPALIVE_SECONDS`                    | `25`                | Keep-alive on idle SSE streams                                      |

## API overview

Full reference: [`docs/api.md`](../../docs/api.md). Every call except tenant management and provider webhooks
carries `Authorization: Bearer <tenant key>`.

- `/v1/tenants`: create, list, delete (admin token).
- `/v1/devices`, `/v1/geofences`, `/v1/webhooks`: put, list, get, delete.
- `POST /v1/positions`: batch ingest, optional `Idempotency-Key`.
- `POST /v1/ingest/:tenantId/:provider`: Flespi, Traccar and generic webhooks, authenticated with the tenant's ingest secret.
- `GET /v1/devices/:ident/{latest,track,stats,messages}`, `GET /v1/intervals`, `GET /v1/events`: reads, cursor-paged.
- `GET /v1/stream`: Server-Sent Events of live positions, events and intervals.
- `GET /healthz`.

Webhooks are delivered from a Postgres outbox with retries and exponential backoff (up to 24 hours). Each
request carries `fleet-engine-signature: sha256=<hmac of the body>`; verify it with the SDK's
`verifyWebhookSignature`.

## Limits

- The SSE bus is in-process: run a single instance, or live streams miss events from other instances.
- No odometer or engine-hour accumulators, no driver attribution.
- Concurrent requests with the same `Idempotency-Key` may both be processed; sequential retries are exact.
- Geofences are named by their id in analysis output.

## Licence

AGPL-3.0-only, copyright 2026 Asset Track. The libraries under `packages/` are Apache-2.0.
