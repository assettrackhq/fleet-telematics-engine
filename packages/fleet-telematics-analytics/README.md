# fleet-telematics-analytics

Trip detection, idle time, speeding, harsh braking, fuel events, geofences and driver
scoring from raw GPS telematics messages.

Messages in, facts out. The package takes what a tracker sends — position, speed, ignition,
fuel level, whatever sensors the vehicle carries — and answers the questions a fleet
actually asks: where did this vehicle drive, how long did it sit with the engine running,
where did it speed, where did somebody brake hard enough to matter, when did the tank lose
forty litres in four minutes, and what is this driver's score.

It is extracted from [Routly](https://github.com/assettrackhq/fleet-management-platform-routly), where it has run
against live fleets, and it is Apache-2.0 so it can be used in closed products.

## What it is not

It does not talk to devices. It has no server, no database and no scheduler. Feeding it and
storing what it answers are the application's job — see
[`fleet-telematics-store`](../fleet-telematics-store) for the storage half.

It does not send alerts, render reports or generate PDFs. Those need mail, templates and a
queue, and a library that drags them in stops being a library.

## Install

```sh
npm install fleet-telematics-analytics
```

Not published yet; inside this workspace use `workspace:*`.

## What is inside

| Area | Exports |
|---|---|
| Batch pipeline | `processMessagesBatch`: messages and prior calculator state in, events and new state out |
| Calculators | trips, idle, speeding, harsh driving, fuel, eco-driving, geofences; `getCalculatorNames` |
| Interval engine | `IntervalEngine`, `IntervalSweeper`, `ConnectivityMonitor`: closes and stores intervals through ports |
| Profiles | `DEFAULT_PROFILES`, `LAYER_SCHEMAS`, layer resolution: thresholds per device, with defaults |
| Scoring | penalty-to-score curve, violation vocabulary |
| Geometry | haversine distance, point-in-polygon, point-in-circle |
| Ports | `StateStore`, `EngineContext`, `JobContext`: what the host application implements |

`processMessagesBatch` is pure: it reads the state it is given and returns the state to persist. Storage,
configuration lookup and scheduling are ports the host supplies. [`apps/server`](../../apps/server) is a complete
host implementation over PostgreSQL.

```ts
import { processMessagesBatch } from 'fleet-telematics-analytics';

// contexts: one MessageContext per normalized message; states: calculator state per device.
const { events, stateUpdates } = processMessagesBatch(contexts, states);
```

## Licence

Apache-2.0, copyright 2026 Asset Track. `private: true` in `package.json` is deliberate: nothing is published yet, and
that flag is what stops an accidental `npm publish`. It comes off on the day the package is
released, not before.
