import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, HarshState } from '../types/index.js';
import { BaseCalculator } from './BaseCalculator.js';
import {
  detectAcceleration,
  detectBraking,
  detectCornering,
  type HarshHost,
} from './harshDetectors.js';

/**
 * HarshEventCalculator
 *
 * Derives harsh driving events from consecutive GPS messages:
 * - HARSH_ACCELERATION: rapid speed increase
 * - HARSH_BRAKING: rapid speed decrease
 * - HARSH_CORNERING: high lateral acceleration from heading change
 */
class HarshEventCalculator extends BaseCalculator {
  readonly name = 'harsh';

  private readonly host: HarshHost = {
    createEvent: (...args) => this.createEvent(...args),
    toRad: (deg) => this.toRad(deg),
  };

  /**
   * These three defaults are inherited from passenger-car telematics, and only
   * one of them survives contact with a truck fleet. Measured over 8,133 pairs
   * of consecutive in-motion readings from twelve loaded trucks:
   *
   *                 median    p99    highest ever    fires at
   *   cornering      0.12     1.93       3.31        p99.1
   *   braking        0.28     1.81       3.06        p99.97
   *   acceleration   0.21     0.83       1.25        never
   *
   * Harsh acceleration cannot fire on such a fleet. The hardest acceleration
   * these vehicles have ever recorded is half its threshold, so the detector
   * contributes nothing to the eco-score and never will — which also means the
   * score currently rests almost entirely on cornering.
   *
   * The cause is the sampling rate, not the driving. Speed is differenced
   * across readings five to ten seconds apart, so what is measured is the
   * average over that window, not the peak inside it; a hard launch averages
   * out to about a third of its true peak. A threshold in the 2.5 m/s² range
   * describes an instant, and nothing here measures instants. These are also
   * loaded trucks — 224 to 465 L tanks — which corner and accelerate far more
   * gently than the cars these numbers were written for.
   *
   * So the choice is to re-derive all three for this sampling rate, or to take
   * the events from the device's own accelerometer, which measures the peak
   * directly. Re-deriving is not a code change: it moves every driver's score,
   * so it belongs to whoever owns the scoring, and the numbers above are here
   * so that decision starts from measurement.
   */
  private readonly DEFAULT_ACCEL_THRESHOLD = 2.5; // m/s²
  private readonly DEFAULT_BRAKE_THRESHOLD = 3.0; // m/s²
  private readonly DEFAULT_CORNER_THRESHOLD = 2.0; // m/s²
  private readonly MIN_TIME_DELTA_S = 1;

  /**
   * Longest gap over which a speed difference still means anything as
   * acceleration.
   *
   * What this class computes is the *average* rate of change between two
   * readings, and it compares that to thresholds written for the instantaneous
   * value. The two only agree when the gap is short. Over thirty seconds they
   * do not agree at all: a two-second emergency stop at 5 m/s² averages out to
   * 0.3, and a reading that says "0.3 m/s² over half a minute" is not a
   * description of braking.
   *
   * Measured on a truck fleet, 10,377 consecutive pairs, median gap 8 s: p50 0.22
   * m/s², p95 0.97, p99 1.67, and four samples above the 3.0 threshold. The
   * detector was therefore firing about once a day across a hundred vehicles —
   * not because the driving is gentle, but because the arithmetic cannot see
   * it. Ten seconds is the honest ceiling for this input; the real fix is the
   * tracker's own accelerometer, which samples inside the device and is not
   * read by any provider here yet.
   */
  private readonly MAX_TIME_DELTA_S = 10;

  getInitialState(): Record<string, unknown> {
    return {};
  }

  rehydrateState(state: Record<string, unknown>): Record<string, unknown> {
    const s = state as HarshState;
    return {
      ...s,
      lastTimestamp: this.toDate(s.lastTimestamp),
      lastAccelEventTime: this.toDate(s.lastAccelEventTime),
      lastBrakeEventTime: this.toDate(s.lastBrakeEventTime),
      lastCornerEventTime: this.toDate(s.lastCornerEventTime),
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const s = state as HarshState;
    const events: Event[] = [];
    const speed = message.speed;
    const course = message.course;
    const ts = message.timestamp;

    if (speed === null || speed === undefined) {
      return { newState: s, events };
    }

    if (s.lastSpeed !== undefined && s.lastTimestamp) {
      const timeDeltaS = (ts.getTime() - s.lastTimestamp.getTime()) / 1000;

      if (timeDeltaS >= this.MIN_TIME_DELTA_S && timeDeltaS <= this.MAX_TIME_DELTA_S) {
        const accelThreshold = s.configAccelThreshold ?? this.DEFAULT_ACCEL_THRESHOLD;
        const brakeThreshold = s.configBrakeThreshold ?? this.DEFAULT_BRAKE_THRESHOLD;
        const cornerThreshold = s.configCornerThreshold ?? this.DEFAULT_CORNER_THRESHOLD;

        detectAcceleration(
          this.host,
          s,
          events,
          vehicleId,
          speed,
          timeDeltaS,
          ts,
          message,
          accelThreshold
        );
        detectBraking(
          this.host,
          s,
          events,
          vehicleId,
          speed,
          timeDeltaS,
          ts,
          message,
          brakeThreshold
        );

        if (course !== null && s.lastCourse !== undefined) {
          detectCornering(
            this.host,
            s,
            events,
            vehicleId,
            speed,
            course,
            timeDeltaS,
            ts,
            message,
            cornerThreshold
          );
        }
      }
    }

    s.lastSpeed = speed;
    s.lastCourse = course ?? s.lastCourse;
    s.lastTimestamp = ts;
    s.lastLat = message.lat ?? s.lastLat;
    s.lastLon = message.lon ?? s.lastLon;

    return { newState: s, events };
  }
}

export const harshEventCalculator = new HarshEventCalculator();
