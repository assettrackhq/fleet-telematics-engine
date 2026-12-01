import type { TripProfile } from '../../analysis-config/tripProfile.js';
export type TripStartReason = 'ignition_on' | 'movement_detected' | 'unknown';
/** `gps_gap`: the unit fell silent for longer than its `maxGapMs` (#115). */
export type TripEndReason = 'ignition_off' | 'idle_timeout' | 'gps_gap' | '';

export interface TripEndCheck {
  shouldEnd: boolean;
  reason: TripEndReason;
  /**
   * When the trip actually ended — the moment the vehicle stopped moving,
   * which is earlier than the sample that let us conclude it. Without this the
   * recorded duration would include however long we waited to be sure.
   */
  endedAt?: Date;
}

/**
 * The trip thresholds are defined once, with the other analysis profiles, so
 * that the configurable shape and the shape the calculator consumes cannot
 * drift apart. Kept as an alias because the calculator has always called them
 * thresholds and the tests read better for it.
 */
export type TripThresholds = TripProfile;
