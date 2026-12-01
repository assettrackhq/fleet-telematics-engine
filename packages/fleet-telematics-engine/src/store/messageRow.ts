import type { NormalizedMessage } from './message.js';
import { openSensors } from './openSensors.js';
import { formatDateTimeUtc } from './time.js';

/**
 * Canonical NormalizedMessage → telemetry-column mapping.
 *
 * Both storage backends use this for the required columns, so a point written
 * to Postgres and the same point written to ClickHouse hold identical values.
 * Both backends keep unreported optional measurements NULL. Keeping two copies of the
 * clamping rules is exactly how the two backends would silently drift apart.
 *
 * The ceilings below are the ClickHouse column widths, because ClickHouse is
 * the strict half of the pair: Postgres takes any `Int`, ClickHouse refuses a
 * value its column cannot hold and fails the whole insert with it. An insert
 * that fails answers the provider 500, the provider redelivers the same batch,
 * and the batch fails again — so one glitched reading stops ingestion for that
 * vehicle permanently. Clamping here is what keeps a bad number a bad number
 * instead of an outage.
 */

/** `speed UInt8`. Past anything a road vehicle does, so the clamp loses nothing. */
const MAX_SPEED_KMH = 255;
/** `satellites UInt8`. A constellation of 255 is already nonsense. */
const MAX_SATELLITES = 255;
/** `gsm_signal UInt8`. Providers report 0–31 or 0–100 depending on the scale. */
const MAX_GSM_SIGNAL = 255;

/**
 * Round into the range an unsigned fixed-width column will take.
 *
 * Negatives and NaN come off the wire the same way an out-of-range number does
 * — a device with a flat backup battery, a provider filling a gap — and none of
 * them is a reading. They land on 0 rather than `null`, which a non-nullable
 * column would refuse in turn.
 */
function unsigned(value: number | null | undefined, max: number): number {
  const rounded = Math.round(value ?? 0);
  if (!Number.isFinite(rounded)) return 0;
  return Math.min(Math.max(rounded, 0), max);
}

/**
 * An optional measurement: the number, or null when the tracker sent none.
 * Null is "unknown", and a ClickHouse column that is Nullable keeps it so; 0
 * would read as a reading (an empty tank, a flat battery).
 */
function optionalFinite(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) ? value : null;
}

function optionalUnsigned(value: number | null | undefined, max: number): number | null {
  return value != null && Number.isFinite(value) ? unsigned(value, max) : null;
}

/** Same guard for the float columns, which take any magnitude but not NaN. */
function finite(value: number | null | undefined): number {
  const numeric = value ?? 0;
  return Number.isFinite(numeric) ? numeric : 0;
}

/** Speed in km/h, clamped to what `speed UInt8` holds. */
export function normalizeSpeed(speed: number | null | undefined): number {
  return unsigned(speed, MAX_SPEED_KMH);
}

/**
 * Course is a compass bearing: round and wrap into [0, 360).
 *
 * `% 360` on its own keeps the sign, so a device reporting -10 stayed -10 —
 * which `course UInt16` refuses. The second modulo brings a negative bearing
 * round to the positive one it means.
 */
export function normalizeCourse(course: number | null | undefined): number {
  const rounded = Math.round(course ?? 0);
  if (!Number.isFinite(rounded)) return 0;
  return ((rounded % 360) + 360) % 360;
}

/** Snake_case row as ClickHouse stores it (timestamp pre-formatted as text). */
export function messageToRow(message: NormalizedMessage): Record<string, unknown> {
  return {
    ident: message.ident ?? '',
    timestamp: formatDateTimeUtc(message.timestamp),
    lat: finite(message.lat),
    lon: finite(message.lon),
    speed: normalizeSpeed(message.speed),
    course: normalizeCourse(message.course),
    ignition: message.ignition ? 1 : 0,
    fuel_level: optionalFinite(message.fuelLevel),
    mileage: optionalFinite(message.mileage),
    altitude: optionalFinite(message.altitude),
    satellites: optionalUnsigned(message.satellites, MAX_SATELLITES),
    hdop: optionalFinite(message.hdop),
    gsm_signal: optionalUnsigned(message.gsmSignal, MAX_GSM_SIGNAL),
    battery_voltage: optionalFinite(message.batteryVoltage),
    external_voltage: optionalFinite(message.externalVoltage),
    sensors: openSensors(message),
  };
}

/** camelCase row for the Postgres insert's JSON batch (timestamp stays a Date). */
export function messageToCamelRow(message: NormalizedMessage) {
  return {
    ident: message.ident ?? '',
    timestamp: message.timestamp,
    lat: finite(message.lat),
    lon: finite(message.lon),
    speed: normalizeSpeed(message.speed),
    course: normalizeCourse(message.course),
    ignition: message.ignition ? 1 : 0,
    fuelLevel: optionalFinite(message.fuelLevel),
    mileage: optionalFinite(message.mileage),
    altitude: optionalFinite(message.altitude),
    satellites: optionalUnsigned(message.satellites, MAX_SATELLITES),
    hdop: optionalFinite(message.hdop),
    gsmSignal: optionalUnsigned(message.gsmSignal, MAX_GSM_SIGNAL),
    batteryVoltage: optionalFinite(message.batteryVoltage),
    externalVoltage: optionalFinite(message.externalVoltage),
    // The same open set the ClickHouse row carries, so a point written to
    // either backend answers the same questions.
    sensors: openSensors(message),
  };
}
