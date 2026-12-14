# HTTP API (v1)

The server is multi-tenant. A tenant is an opaque owner of devices: one fleet, one customer, one
platform. The engine knows nothing about users, vehicles as business objects or drivers as people;
those stay in the platform that calls it.

## Auth

- `ENGINE_ADMIN_TOKEN` (env) authorises tenant management: `Authorization: Bearer <admin token>`.
- Every other call carries a tenant key: `Authorization: Bearer <tenant key>`. Keys are stored hashed.
- Provider webhooks authenticate the provider's way (flespi token, traccar secret), scoped to a tenant
  by the path.

## Tenants (admin)

| Method | Path              | Body       | Returns                                        |
| ------ | ----------------- | ---------- | ---------------------------------------------- |
| POST   | `/v1/tenants`     | `{ name }` | `{ id, name, apiKey }` (the key is shown once) |
| GET    | `/v1/tenants`     |            | `{ items: [{ id, name, createdAt }] }`         |
| DELETE | `/v1/tenants/:id` |            | 204; removes the tenant and everything it owns |

## Devices

A device is a tracker identified by `ident` (IMEI or serial), unique within a tenant.

| Method | Path                 | Body                                        | Returns     |
| ------ | -------------------- | ------------------------------------------- | ----------- |
| PUT    | `/v1/devices/:ident` | `{ label?, sensors?, profile?, metadata? }` | the device  |
| GET    | `/v1/devices`        |                                             | `{ items }` |
| GET    | `/v1/devices/:ident` |                                             | the device  |
| DELETE | `/v1/devices/:ident` |                                             | 204         |

- `sensors`: how raw parameters map to engine sensors (fuel level, ignition, odometer, …) with optional
  calibration tables.
- `profile`: analysis thresholds (trip, idle, speeding, harsh driving, fuel, scoring); anything left out
  falls back to the defaults, see `GET /v1/profile/defaults`.
- `metadata`: free JSON the engine stores and returns untouched (for example the platform's vehicle id).

## Geofences

| Method | Path                | Body                                                                                                      |
| ------ | ------------------- | --------------------------------------------------------------------------------------------------------- |
| PUT    | `/v1/geofences/:id` | `{ name?, type: 'circle', lat, lon, radiusM }` or `{ name?, type: 'polygon', geometry: GeoJSON Polygon }` |
| GET    | `/v1/geofences`     |                                                                                                           |
| DELETE | `/v1/geofences/:id` |                                                                                                           |

## Ingest

| Method | Path                             | Notes                                                                               |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------- |
| POST   | `/v1/positions`                  | `{ positions: Position[] }`; header `Idempotency-Key` makes a retried batch a no-op |
| POST   | `/v1/ingest/:tenantId/:provider` | provider webhooks: `flespi`, `traccar`, `generic`                                   |

`Position`: `{ ident, occurredAt, lat, lon, speedKmh?, headingDeg?, altitudeM?, satellites?, valid?, ignition?, odometerKm?, params? }`.
`params` is the device's raw parameter map; sensor mappings read from it.

Unknown idents are stored and reported back as `unmatched`; no calculator runs for them.

## Read

| Method | Path                          | Query                                                                                               |
| ------ | ----------------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/v1/devices/:ident/latest`   |                                                                                                     |
| GET    | `/v1/devices/:ident/track`    | `from`, `to`                                                                                        |
| GET    | `/v1/devices/:ident/messages` | `from`, `to`, `limit`, `cursor`                                                                     |
| GET    | `/v1/devices/:ident/stats`    | `from`, `to`                                                                                        |
| GET    | `/v1/intervals`               | `ident?`, `kind?` (trip, idle, speeding, harsh, refuel, drain, geofence, …), `from`, `to`, `cursor` |
| GET    | `/v1/events`                  | `ident?`, `type?`, `from`, `to`, `cursor`                                                           |

Times are ISO-8601 UTC. Lists page by opaque `cursor`.

## Out

- `PUT /v1/webhooks/:id` `{ url, secret, kinds?: string[] }` subscribes to closed intervals and events.
  Each delivery is a POST with `Fleet-Engine-Delivery` (stable id, use it to de-duplicate),
  `Fleet-Engine-Signature` (`sha256=` HMAC of the body with `secret`), retried with backoff for 24 h.
- `GET /v1/stream` is Server-Sent Events: `position`, `interval`, `event` for the tenant's devices.
