import type { SensorDefinitions } from 'fleet-telematics-ingest';
import type { NormalizedMessage } from 'fleet-telematics-ingest';
import { selectTier } from './runner.js';
import type { Scoring } from './schema.js';

/**
 * Harsh manoeuvres from GPS deltas, for vehicles without an accelerometer.
 *
 * The device calculators (`harsh-acceleration` and siblings) fire on the
 * tracker's own `harshEvent` sensor and never see these vehicles; this bridge
 * writes the same slugs from consecutive GPS readings so their harsh braking
 * still counts. A vehicle with a `harshEvent` sensor defined is left alone —
 * the device path owns it, and writing both would double-count the same stop.
 *
 * Thresholds are the p99+ measurements from `HarshEventCalculator`'s comment,
 * not the old calculator's car-derived defaults: at a 5–10 s sampling rate a
 * hard launch averages out, so passenger-car thresholds would either never
 * fire (acceleration) or fire on noise.
 *
 * Magnitude converts to g (÷ 9.81) because the tiers are written in g, the
 * unit the accelerometer reports. Detection itself stays in m/s², the unit
 * the measurements were taken in.
 */

const MIN_SPEED_KMH = 10;
const MIN_TIME_DELTA_S = 1;
const MAX_TIME_DELTA_S = 10;
const MS_PER_G = 9.81;

const FALLBACK_ACCEL_THRESHOLD = 1.0;
const FALLBACK_BRAKE_THRESHOLD = 1.8;
const FALLBACK_CORNER_THRESHOLD = 2.0;

/** What the detector needs from the reading before this one. */
export type GpsSample = Pick<NormalizedMessage, 'timestamp' | 'speed' | 'course'>;

/** The criteria this bridge writes under — the device calculators' slugs. */
export const GPS_HARSH_SLUGS: ReadonlySet<string> = new Set([
  'harsh-acceleration',
  'harsh-braking',
  'harsh-cornering',
]);

export interface GpsHarshDetection {
  slug: 'harsh-acceleration' | 'harsh-braking' | 'harsh-cornering';
  /** Peak magnitude in g, the unit the tiers are written in. */
  valueG: number;
  speedKmh: number;
}

function angleDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * One message pair, every harsh move in it.
 *
 * Several can fire on the same pair — a hard brake inside a sharp turn is two
 * violations under two criteria, the same as the old pipeline emits. Pure:
 * same pair in, same answer out, which is what makes it unit-testable without
 * Redis, Postgres, or a profile ladder.
 *
 * `previous` is only the three fields the arithmetic reads, so the reading
 * carried across webhook batches in Redis can stand in for a whole message.
 */
export function detectGpsHarsh(
  previous: GpsSample,
  message: NormalizedMessage
): GpsHarshDetection[] {
  const out: GpsHarshDetection[] = [];
  const speed = message.speed;
  const prevSpeed = previous.speed;
  if (speed === null || prevSpeed === null) return out;

  const dtS = (message.timestamp.getTime() - previous.timestamp.getTime()) / 1000;
  if (!(dtS >= MIN_TIME_DELTA_S && dtS <= MAX_TIME_DELTA_S)) return out;

  const accel = (speed - prevSpeed) / 3.6 / dtS;
  if (speed >= MIN_SPEED_KMH && accel > FALLBACK_ACCEL_THRESHOLD) {
    out.push({ slug: 'harsh-acceleration', valueG: accel / MS_PER_G, speedKmh: speed });
  }

  const decel = (prevSpeed - speed) / 3.6 / dtS;
  if (prevSpeed >= MIN_SPEED_KMH && decel > FALLBACK_BRAKE_THRESHOLD) {
    out.push({ slug: 'harsh-braking', valueG: decel / MS_PER_G, speedKmh: speed });
  }

  if (
    message.course !== null &&
    previous.course !== null &&
    message.lat !== null &&
    message.lon !== null
  ) {
    const avgSpeedMS = (speed + prevSpeed) / 2 / 3.6;
    if (avgSpeedMS >= MIN_SPEED_KMH / 3.6) {
      const lateral =
        Math.abs(avgSpeedMS * ((angleDiff(message.course, previous.course) * Math.PI) / 180)) / dtS;
      if (lateral > FALLBACK_CORNER_THRESHOLD) {
        out.push({ slug: 'harsh-cornering', valueG: lateral / MS_PER_G, speedKmh: speed });
      }
    }
  }

  return out;
}

/**
 * True when the vehicle has a `harshEvent` sensor defined — then this bridge
 * stands down for every message, not just the ones carrying a reading.
 *
 * Asked of the vehicle, never of the message: a tracker with Green Driving
 * sends the parameter only on the message that saw the manoeuvre, so a
 * per-message check would let GPS write the same stop the device reports a
 * second later, and the brake would count twice.
 */
export function hasHarshSensor(definitions: SensorDefinitions | undefined): boolean {
  return definitions !== undefined && Object.hasOwn(definitions, 'harshEvent');
}

export interface GpsHarshScored {
  slug: GpsHarshDetection['slug'];
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  tier: number;
  weight: number;
  valueG: number;
}

/** Score a detection against the criterion's own tiers (resolved, not builtin). */
export function scoreGpsHarsh(detection: GpsHarshDetection, scoring: Scoring): GpsHarshScored {
  const { index, weight, severity } = selectTier(scoring.tiers, detection.valueG);
  return { slug: detection.slug, severity, tier: index, weight, valueG: detection.valueG };
}

export interface GpsHarshRow {
  type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  begin: Date;
  end: Date;
  partition: string;
  metrics: Record<string, unknown>;
}

/**
 * A detection as an Activity row, point-shaped: begin and end are the message
 * that saw it. The caller fills vehicle, driver, version and stores it.
 */
export function toActivityRow(scored: GpsHarshScored, message: NormalizedMessage): GpsHarshRow {
  return {
    type: scored.slug,
    severity: scored.severity,
    begin: message.timestamp,
    end: message.timestamp,
    partition: '',
    metrics: {
      tier: scored.tier,
      weight: scored.weight,
      value: scored.valueG,
      source: 'gps',
      duration: 0,
      distance: 0,
      maxSpeed: message.speed ?? 0,
      startLat: message.lat,
      startLon: message.lon,
      endLat: message.lat,
      endLon: message.lon,
    },
  };
}
