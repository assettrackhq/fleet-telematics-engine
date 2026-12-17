# Changelog

## 0.12.1

- `planMappingSensors` plans a mapping that went through `sensorDefinitionsSchema` again. Since 0.5.0
  the schema fills in `extend: false` on every measurement sensor, which a compiled sensor list never
  writes, so any stored mapping with a measurement sensor answered `null`. A mapping with
  `extend: true` still answers `null`: a sensor list cannot say it.

## 0.12.0

- The engine remembers each vehicle's geofences between batches, under the state key
  `geofence-memory` (`ZONE_MEMORY_KEY`): the last fix it accepted and the geofences that fix was in.
  It is written once per vehicle per batch while the fleet has geofences, with the interval states'
  TTL.
- A vehicle already in a geofence stays in it until it is more than `ZONE_BAND_M` (25 m) outside:
  past a circle's rim, a polygon's outline or a hole's edge, or a corridor's side. Entering still
  takes the exact shape.
- A fix that is not a position neither moves a vehicle into a geofence nor out of one: with
  `positionValid` false, fewer than `ZONE_MIN_SATELLITES` (3) satellites or an HDOP above
  `ZONE_MAX_HDOP` (5). The vehicle keeps the geofences of the last fix that passed, and a message
  without coordinates is still in none.
- A geofence the straight line between two accepted fixes passes through counts for the later
  message, when neither fix is in it, the fixes are at most `ZONE_CROSSING_MAX_GAP_S` (120 s) and
  `ZONE_CROSSING_MAX_M` (5 km) apart. A zone alert with no dwell fires on a gate driven through
  between two reports; a visit still needs its minute inside.
- Each geofence is tested against its bounding box first, its band and width included, so a fleet
  with hundreds of zones measures only the few near the vehicle.
- `distanceToLine` places each segment's end the short way from its start: a segment across 180°
  no longer reads as one across 0° for a point on the far side of the earth, so a `LINE` geofence
  may cross 180°.
- `isPointNearGeofence(lat, lon, geofence, bandM)` and `shortLon(delta)` are exported.

## 0.11.0

- `ConnectivityMonitor` pairs every `:start` with an `:end`. A silence is opened once it has lasted
  `max(minActiveS, minDurationS)`, so one announced open is always long enough to be stored. A
  silence that began and ended between two runs announces its `:start` together with its `:end`,
  under the id a run that saw it open would have used.
- A geofence takes `timeZone`, an IANA zone, `UTC` when absent; `activeDays` (0 is Sunday) and the
  active hours are read in it, across DST changes, and a window past midnight wraps.
- A `LINE` geofence measures across 180° of longitude the short way round.
- A message whose timestamp cannot be read is outside every `datetime` window and every geofence
  schedule, where `Intl` would have thrown.

## 0.10.0

- `IntervalSweeper.sweep` returns `transitions`: the `:end` of every interval it closes whose
  calculator has `notifications.onEnd`, with the id, timestamp and data the engine gives the same
  end. `ConnectivityMonitor.run` returns the `:start` of each silence it opens and the `:end` of each
  it closes, under the same rule. An interval closed by a timer now reaches the alert pipeline.
  The existing counts stay.
- A `datetime` selector takes `zone`, an IANA time zone, `UTC` by default. `days`, `from` and `to`
  are read in it, across DST changes. A zone `Intl` does not know is refused when it is saved.

## 0.9.0

- A geofence may be a `LINE`: its `geometry` is a GeoJSON LineString and its `radius` is half the
  corridor's width in metres. A point is inside within `radius` of the line, ends included, so the
  corridor has round caps. A line without a radius or with fewer than two positions contains nothing.

## 0.7.0

- A measurement sensor definition takes `extend: true` to continue its calibration curve past both
  ends instead of clamping. Without it the curve clamps, as before.
- `bits(x, from, 53)` and `signed(x, 53)` keep every bit; at the full width of 53 they used to lose
  the lowest one or answer 0.
- **Breaking:** `??` next to `||` or `&&` without parentheses (`$a || $b ?? 7`) is refused when the
  expression compiles, as in JavaScript. Write `($a || $b) ?? 7` or `$a || ($b ?? 7)`.

## 0.6.0

- A trip, idle or other interval closes at the last active message once the vehicle reports the
  condition stopped, so silence after an ignition-off no longer joins two drives into one.
- An interval's route keeps at most about 10,000 points: past that every second point is dropped and
  the last fix is always kept.
- Interval rows are written before engine state, so a failed row write is retried instead of lost.
- The connectivity monitor records every silence of at least its threshold, not only the latest one,
  and counts a unit that sends messages without a fix as connected.
- **Breaking:** the telemetry port gains a required `silences(after, atLeastS)`.

## 0.5.0

- `calibrate(value, points, { extend: true })` continues the slope of the first two points below
  the start and of the last two above the end instead of clamping. Without the option it clamps, as
  before.
- Expressions gain `$[Name]` for sensor names with spaces, `a ?? b` for the first non-null value,
  `prev(x)` for a parameter's or a sensor's previous value, and, in the mapping context, `bit`,
  `bits`, `signed`, `substr`, `len`, `lower`, `upper`, `ltrim`, `rtrim`, `lfill` and `dec`.
- `CompiledExpression.references` lists the sensors, previous sensors and parameters an
  expression reads.
- **Breaking:** `compile()` now refuses an unknown function anywhere in an expression, including a
  branch that never runs, and a malformed `previous()` or `prev()`. A stored selector with an
  unknown function in a dead branch (`if(false, fetch(1), 0)`) used to compile and now fails when
  it is constructed; `expressionSchema` rejects it when it is saved.
