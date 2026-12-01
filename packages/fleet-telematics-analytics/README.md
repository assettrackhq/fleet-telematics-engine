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

## State of the extraction

Being carved out of Routly module by module. Each step moves code without changing
behaviour, proven by Routly's own suite staying green — 794 tests at the time of writing.

| In the package  |                                                                           |
| --------------- | ------------------------------------------------------------------------- |
| Geometry        | haversine distance, point-in-polygon, point-in-circle                     |
| Geofence shapes | `GeofenceData`, `GeofenceMatch`, `VehicleGeofenceState`, `GeoJSONPolygon` |
| Scoring         | penalty-to-score curve, violation vocabulary                              |
| `StateStore`    | the port a stateful calculator writes through                             |

| Still in Routly                                                       | Why it has not moved                                                                                        |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Calculators — trips, idle, speeding, harsh driving, fuel, eco, driver | four files reach into Prisma; needs `ConfigStore` first                                                     |
| Normalizer and sensor mapping                                         | depends on `CalibrationPoint` and `isUsableCalibration`, which sit in a private package next to zod schemas |

## Licence

Apache-2.0, copyright 2026 Asset Track. `private: true` in `package.json` is deliberate: nothing is published yet, and
that flag is what stops an accidental `npm publish`. It comes off on the day the package is
released, not before.
