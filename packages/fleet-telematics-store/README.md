# fleet-telematics-store

Telemetry storage for fleet tracking: one interface, PostgreSQL and ClickHouse behind it.

A fleet writes a position every few seconds per vehicle and then asks for a month of them
at once. That is two different databases' idea of a good time, so the storage sits behind
one interface and the application picks the engine by configuration rather than by import.

Extracted from [Routly](https://github.com/assettrackhq/fleet-management-platform-routly), Apache-2.0.

## Why the shapes live here

`TelemetryRow`, `TelemetryStats`, `TrackPoint` and `TrackOptions` were declared inside
Routly's ClickHouse plugin, which meant the PostgreSQL implementation imported its own
contract from the folder of its rival. Nothing broke, and nobody could add a third backend
without pulling ClickHouse in with it.

## State of the extraction

`TelemetryStore`, its `NormalizedMessage` input and its query/result types live here.
Routly selects the implementation in `plugins/telemetry/`; ClickHouse and Postgres
implement the same contract without importing one another.

## Licence

Apache-2.0, copyright 2026 Asset Track. `private: true` is deliberate; see the note in
[`fleet-telematics-analytics`](../fleet-telematics-analytics#licence).
