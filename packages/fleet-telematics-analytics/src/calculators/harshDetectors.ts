import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { Event, HarshState } from '../types/index.js';

/** The two `BaseCalculator` helpers the detectors lean on. */
export interface HarshHost {
  createEvent: (
    vehicleId: string,
    type: Event['type'],
    timestamp: Date,
    data: Record<string, unknown>,
    options?: { lat?: number; lon?: number }
  ) => Event;
  toRad: (deg: number) => number;
}

const MIN_SPEED_KMH = 10;
const COOLDOWN_MS = 5000;

export function detectAcceleration(
  host: HarshHost,
  s: HarshState,
  events: Event[],
  vehicleId: string,
  speed: number,
  timeDeltaS: number,
  ts: Date,
  message: NormalizedMessage,
  threshold: number
): void {
  const accel = (speed - s.lastSpeed!) / 3.6 / timeDeltaS;
  if (accel <= threshold || speed < MIN_SPEED_KMH) return;
  if (s.lastAccelEventTime && ts.getTime() - s.lastAccelEventTime.getTime() < COOLDOWN_MS) return;

  events.push(
    host.createEvent(
      vehicleId,
      'HARSH_ACCELERATION',
      ts,
      {
        acceleration: Math.round(accel * 100) / 100,
        speed,
        previousSpeed: s.lastSpeed!,
        duration: timeDeltaS,
      },
      { lat: message.lat ?? undefined, lon: message.lon ?? undefined }
    )
  );
  s.lastAccelEventTime = ts;
}

export function detectBraking(
  host: HarshHost,
  s: HarshState,
  events: Event[],
  vehicleId: string,
  speed: number,
  timeDeltaS: number,
  ts: Date,
  message: NormalizedMessage,
  threshold: number
): void {
  const decel = (s.lastSpeed! - speed) / 3.6 / timeDeltaS;
  if (decel <= threshold || s.lastSpeed! < MIN_SPEED_KMH) return;
  if (s.lastBrakeEventTime && ts.getTime() - s.lastBrakeEventTime.getTime() < COOLDOWN_MS) return;

  events.push(
    host.createEvent(
      vehicleId,
      'HARSH_BRAKING',
      ts,
      {
        deceleration: Math.round(decel * 100) / 100,
        speed,
        previousSpeed: s.lastSpeed!,
        duration: timeDeltaS,
      },
      { lat: message.lat ?? undefined, lon: message.lon ?? undefined }
    )
  );
  s.lastBrakeEventTime = ts;
}

export function detectCornering(
  host: HarshHost,
  s: HarshState,
  events: Event[],
  vehicleId: string,
  speed: number,
  course: number,
  timeDeltaS: number,
  ts: Date,
  message: NormalizedMessage,
  threshold: number
): void {
  const avgSpeedMS = (speed + s.lastSpeed!) / 2 / 3.6;
  if (avgSpeedMS < MIN_SPEED_KMH / 3.6) return;

  const headingDelta = angleDiff(course, s.lastCourse!);
  const headingRateRadS = host.toRad(headingDelta) / timeDeltaS;
  const lateralAccel = Math.abs(avgSpeedMS * headingRateRadS);

  if (lateralAccel <= threshold) return;
  if (s.lastCornerEventTime && ts.getTime() - s.lastCornerEventTime.getTime() < COOLDOWN_MS) return;

  events.push(
    host.createEvent(
      vehicleId,
      'HARSH_CORNERING',
      ts,
      {
        lateralAcceleration: Math.round(lateralAccel * 100) / 100,
        headingChange: Math.round(headingDelta * 10) / 10,
        speed: Math.round(avgSpeedMS * 3.6),
        duration: timeDeltaS,
      },
      { lat: message.lat ?? undefined, lon: message.lon ?? undefined }
    )
  );
  s.lastCornerEventTime = ts;
}

/** Compute signed angle difference handling 360° wrap */
function angleDiff(a: number, b: number): number {
  let diff = a - b;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return Math.abs(diff);
}
