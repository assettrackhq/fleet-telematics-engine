/**
 * Eco-driving domain types.
 *
 * EcoScore is a 0–100 driving-efficiency score, computed per trip at ingest time
 * (on TRIP_END) and persisted onto the Event row (`ecoScore` + `ecoBreakdown`).
 * It is intentionally SEPARATE from the safety/driver score produced by the
 * OBJECTS report + ScoringService.
 *
 * Weights (sum to 1.0 when RPM telemetry is present):
 *   fuel efficiency 40%, idling 20%, harsh events 20%,
 *   speeding excess 15%, RPM over-rev 5%.
 * When RPM telemetry is absent the 5% over-rev weight is redistributed
 * proportionally across the remaining four components.
 */

export type SeverityLevel = 'Green' | 'Yellow' | 'Red';

/** Thresholds for the traffic-light rating. */
export const ECO_SEVERITY_THRESHOLDS = {
  green: 80, // >= 80 -> Green
  yellow: 60, // 60–79 -> Yellow, < 60 -> Red
} as const;

/** Component weights (RPM present). */
export const ECO_WEIGHTS = {
  fuel: 0.4,
  idling: 0.2,
  harsh: 0.2,
  speeding: 0.15,
  rpm: 0.05,
} as const;

/**
 * Raw per-trip eco metrics accumulated at ingest time. These are the inputs to
 * the scoring engine. All counts are integers; durations are in seconds;
 * distances in km; fuel in liters; speeds in km/h.
 */
export interface TripEcoMetrics {
  /** Trip distance in km. */
  distanceKm: number;
  /** Trip moving + idle duration in seconds. */
  durationSec: number;
  /** Seconds spent idling (speed < 5 km/h with ignition on) during the trip. */
  idleSec: number;
  /** Harsh acceleration count during the trip (reused from HarshEventCalculator). */
  harshAccelCount: number;
  /** Harsh braking count during the trip. */
  harshBrakeCount: number;
  /** Harsh cornering count during the trip. */
  harshCornerCount: number;
  /**
   * Cumulative speeding excess in km/h·sec — sum over samples of
   * max(0, speed - threshold) * sampleSeconds. Captures both severity & duration.
   */
  speedingExcessKmhSec: number;
  /**
   * Seconds the engine was running during the trip, or null when it could not
   * be told. Idling is scored against this, not against total trip time.
   */
  engineOnSec: number | null;
  /**
   * Fuel consumed during the trip in liters: the level where the trip began
   * minus the level at its end, plus anything refilled on the way. Null when
   * the sensor did not report often enough to measure it.
   */
  fuelConsumedLiters: number | null;
  /**
   * Share (0–1) of the trip's messages that carried a fuel reading. Explains a
   * neutral fuel score: a fuel sensor is frequently silent, and
   * "we could not measure it" is a different statement from "it was average".
   */
  fuelCoverage: number | null;
  /** Average engine RPM across the trip, or null when RPM telemetry is absent. */
  rpmAvg: number | null;
  /** Peak engine RPM across the trip, or null when absent. */
  rpmPeak: number | null;
  /** Fraction (0–1) of samples spent above the over-rev threshold, or null. */
  rpmOverRevRatio: number | null;
  /** Whether RPM telemetry was present at all for this trip. */
  hasRpm: boolean;
}

/** Per-component contribution to the final EcoScore. */
export interface EcoComponentScore {
  /** Sub-score 0–100 for the component before weighting. */
  score: number;
  /** Effective weight applied (after any RPM redistribution), 0–1. */
  weight: number;
  /** Weighted contribution to the final score (= score * weight). */
  weighted: number;
}

/** Detailed, JSON-serializable breakdown stored in Event.ecoBreakdown. */
export interface EcoBreakdown {
  fuel: EcoComponentScore;
  idling: EcoComponentScore;
  harsh: EcoComponentScore;
  speeding: EcoComponentScore;
  /** Null when RPM telemetry was absent (weight redistributed). */
  rpm: EcoComponentScore | null;
  /** Whether RPM telemetry contributed to the score. */
  rpmIncluded: boolean;
  /** Raw metrics that produced the score (for transparency / debugging). */
  metrics: TripEcoMetrics;
}

/** Final eco score for a single trip. */
export interface EcoScore {
  /** 0–100, rounded to 2 decimals. */
  score: number;
  level: SeverityLevel;
  breakdown: EcoBreakdown;
}
