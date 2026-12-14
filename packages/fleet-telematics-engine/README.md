# fleet-telematics-engine

Open source telematics library: raw GPS tracker messages in; trips, idle time, speeding,
harsh driving, fuel refuels and theft, geofence visits and driver scores out. Postgres or
ClickHouse for storage.

This is the library behind the [fleet-telematics-engine](../../README.md) server. Use it
directly when you want the analytics inside your own backend instead of running a separate
service. [Routly](https://github.com/assettrackhq/routly) works this way. Apache-2.0, so it can
go into closed products.

Until it is on npm, install the tarball attached to a
[GitHub release](https://github.com/assettrackhq/fleet-telematics-engine/releases):

```sh
npm install https://github.com/assettrackhq/fleet-telematics-engine/releases/download/v0.4.0/fleet-telematics-engine-0.4.0.tgz
# only if you store telemetry in ClickHouse:
npm install @clickhouse/client
```

## What is inside

| Area            | Exports                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Ingest          | `FlespiProvider`, `TraccarProvider`, `GenericHttpProvider`, `registerProvider`, `getProvider`; the normalizer |
| Sensors         | sensor definitions, units, calibration tables, expressions over raw parameters                                |
| Batch pipeline  | `processMessagesBatch`: messages and prior calculator state in, events and new state out                      |
| Calculators     | trips, idle, speeding, harsh driving, fuel, eco driving, geofences                                            |
| Interval engine | `IntervalEngine`, `IntervalSweeper`, `ConnectivityMonitor`, `IntervalBackfill`                                |
| Profiles        | `DEFAULT_PROFILES`, `LAYER_SCHEMAS`: thresholds per device, with defaults                                     |
| Scoring         | penalty-to-score curve, violation vocabulary                                                                  |
| Geometry        | haversine distance, point-in-polygon, point-in-circle                                                         |
| Storage         | `TelemetryStore` and its row, track and stats types                                                           |
| Ports           | `StateStore`, `EngineContext`, `JobContext`: what the host application implements                             |

The library has no server, scheduler or database connection of its own. Storage, configuration
lookup and scheduling are ports that the host supplies.
[`apps/server`](../../apps/server) is a complete host on Postgres.

## Use

```ts
import { FlespiProvider, processMessagesBatch, registerProvider } from 'fleet-telematics-engine';

registerProvider(
  new FlespiProvider(() => ({
    allowUnauthenticatedIngest: false,
    allowIpBypass: false,
    webhookSecret: process.env.FLESPI_WEBHOOK_SECRET,
  }))
);

// contexts: one MessageContext per normalized message; states: calculator state per device.
const { events, stateUpdates } = processMessagesBatch(contexts, states);
```

Storage backends sit behind subpaths, so code that uses neither never loads a database client:

```ts
import { createPostgresTelemetryStore } from 'fleet-telematics-engine/postgres';
import { createClickhouseTelemetryStore } from 'fleet-telematics-engine/clickhouse';
```

The schemas they expect are in [`schema/`](schema).

## Licence

Apache-2.0, copyright 2026 Asset Track.
