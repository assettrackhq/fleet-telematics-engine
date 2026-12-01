/**
 * What counts as a trip, per unit (#115). Everything downstream is derived
 * from this: distance, fuel per 100 km and every report.
 *
 * Every default is what TripCalculator ran on before the settings reached the
 * unit, and every field added since defaults to "off", so a unit nobody has
 * configured is cut into exactly the trips it was cut into before.
 * `tripDefaults.test.ts` holds that to replayed series.
 */

/**
 * What says the unit is under way. Ignition opens a trip on its own and lets
 * an ignition-off stop end one early; speed and GPS decide movement — speed
 * from the tracker's reading, GPS from the distance between two fixes.
 */
export const TRIP_DETECTION_SOURCES = ['ignition', 'speed', 'gps'] as const;
type TripDetectionSource = (typeof TRIP_DETECTION_SOURCES)[number];

export interface TripProfile {
  /** Which signals detect movement; see TRIP_DETECTION_SOURCES. */
  detection: TripDetectionSource[];
  /**
   * Below this the vehicle is treated as stopped, in km/h.
   *
   * At 5 a lorry crawling through city traffic counted as idle, and after the
   * idle timeout its journey was closed and reopened — which is how one trip
   * became a chain of fragments. A motorway fleet can raise it; an urban one
   * should not.
   */
  speedThreshold: number;
  /** How long a stop may last before it ends the trip rather than pausing it: the minimum parking. */
  idleTimeoutMs: number;
  /** Trips shorter than these are noise and are discarded. */
  minTripDurationMs: number;
  minTripDistanceKm: number;
  minMovingSpeed: number;
  /** Movement, not mere presence — one GPS blip while parked is not a trip. */
  minMovingMs: number;
  /** Ignition-off must persist this long, so a flickering flag cannot end a trip: the minimum stop. */
  ignitionOffGraceMs: number;
  /** A silence longer than this splits the trip at its last message; 0 never splits. */
  maxGapMs: number;
  /** A fix implying more than this, in km/h, is a jump and is dropped; 0 keeps every fix. */
  maxValidSpeedKmh: number;
  /**
   * The unit's sensor, by name, read as its ignition for trips; null reads the
   * ignition channel, as ingest always has.
   */
  ignitionSensor: string | null;
  /** The unit's sensor, by name, that marks a trip private; null classifies nothing. */
  privateSensor: string | null;
}

export const DEFAULT_TRIP_PROFILE: TripProfile = {
  detection: ['ignition', 'speed'],
  speedThreshold: 3,
  idleTimeoutMs: 10 * 60 * 1000,
  minTripDurationMs: 60 * 1000,
  minTripDistanceKm: 0.3,
  minMovingSpeed: 3,
  minMovingMs: 60 * 1000,
  ignitionOffGraceMs: 60 * 1000,
  maxGapMs: 0,
  maxValidSpeedKmh: 0,
  ignitionSensor: null,
  privateSensor: null,
};

/**
 * The profile a unit's trips are cut with. An unpowered unit has no engine:
 * ignition neither opens nor ends its trips, and no ignition sensor is read,
 * whatever a layer says. Speed stands in when nothing else is left.
 */
export function effectiveTripProfile(
  profile: TripProfile | undefined,
  assetClass: string | null | undefined
): TripProfile {
  const base = profile ?? DEFAULT_TRIP_PROFILE;
  if (assetClass !== 'UNPOWERED') return base;
  if (!base.detection.includes('ignition') && base.ignitionSensor === null) return base;
  const detection = base.detection.filter((source) => source !== 'ignition');
  return {
    ...base,
    detection: detection.length > 0 ? detection : ['speed'],
    ignitionSensor: null,
  };
}
