import { harshAcceleration, harshBraking, harshCornering, speeding } from './builtins/behavior.js';
import { idle, parking, stop } from './builtins/motion.js';
import { connectivity, geofenceVisit } from './builtins/presence.js';
import type { CalculatorsProfile } from './schema.js';

/**
 * The bundle every fleet starts with.
 *
 * Delivered as the SYSTEM rung of the ladder, so an operator overrides a
 * threshold without redefining the calculator, and a change to a default
 * reaches everyone who has not overridden it. The four the spec names, written
 * against the sensors the normaliser already produces - nothing here needs the
 * open sensor set to exist first.
 */
export const BUILTIN_CALCULATORS: CalculatorsProfile = {
  idle,
  speeding,
  'harsh-acceleration': harshAcceleration,
  'harsh-braking': harshBraking,
  'harsh-cornering': harshCornering,
  stop,
  parking,
  'geofence-visit': geofenceVisit,
  connectivity,
};

/**
 * The `Activity` types the built-ins write their intervals under. A custom
 * stateful type opens its intervals under its own slug, so one of these would
 * mix with the engine's intervals; the event-type routes reserve them.
 *
 * `trip` is reserved without being an engine calculator: trips are written by
 * `TripCalculator` (see `services/trip-detection/tripActivity.ts`), which is the
 * only trip detector, and read its thresholds from the `trip` analysis profile.
 */
export const BUILTIN_ACTIVITY_SLUGS: readonly string[] = [
  'trip',
  ...Object.values(BUILTIN_CALCULATORS).map((calculator) => calculator.slug),
];
