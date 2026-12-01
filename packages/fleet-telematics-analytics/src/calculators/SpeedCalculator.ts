import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, SpeedState } from '../types/index.js';
import { BaseCalculator } from './BaseCalculator.js';

/**
 * SpeedCalculator
 *
 * Detects speeding events based on configurable speed threshold.
 * Tracks speeding duration and maximum speed during speeding event.
 *
 * Events generated:
 * - SPEEDING_START: When speed exceeds threshold
 * - SPEEDING_END: When speed drops below threshold
 */
// Extended state interface with config injection support
interface SpeedStateWithConfig extends SpeedState {
  configThreshold?: number;
  configMinDuration?: number;
}

export class SpeedCalculator extends BaseCalculator {
  readonly name = 'speed';

  // Default configuration
  private readonly DEFAULT_SPEED_THRESHOLD = 90; // km/h
  private readonly MIN_SPEEDING_DURATION_MS = 10 * 1000; // 10 seconds minimum
  private readonly HYSTERESIS_BUFFER = 2; // km/h buffer to prevent rapid toggling at threshold

  getInitialState(): Record<string, unknown> {
    return {
      isSpeeding: false,
      maxSpeed: 0,
      speedingThreshold: this.DEFAULT_SPEED_THRESHOLD,
    };
  }

  rehydrateState(state: Record<string, unknown>): Record<string, unknown> {
    const s = state as SpeedStateWithConfig;
    return {
      ...s,
      speedingStart: this.toDate(s.speedingStart),
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const speedState = state as SpeedStateWithConfig;
    const events: Event[] = [];

    const currentSpeed = message.speed;
    const currentTimestamp = message.timestamp;

    // Use config from state if available, fallback to speedingThreshold, then default
    const threshold =
      speedState.configThreshold ?? speedState.speedingThreshold ?? this.DEFAULT_SPEED_THRESHOLD;

    // Use config min duration if available, fallback to default
    const minSpeedingDurationMs = speedState.configMinDuration ?? this.MIN_SPEEDING_DURATION_MS;

    if (currentSpeed === null || currentSpeed === undefined) {
      // Reset tracking state when speed becomes unavailable
      if (speedState.speedingStart || speedState.isSpeeding) {
        speedState.isSpeeding = false;
        speedState.speedingStart = undefined;
        speedState.speedingStartLat = undefined;
        speedState.speedingStartLon = undefined;
        speedState.speedingStartSpeed = undefined;
        speedState.maxSpeed = 0;
      }
      return { newState: speedState, events };
    }

    // Use hysteresis to prevent rapid toggling at threshold boundary
    // Start speeding when above threshold, end when below (threshold - buffer)
    const aboveThreshold = speedState.isSpeeding
      ? currentSpeed > threshold - this.HYSTERESIS_BUFFER
      : currentSpeed > threshold;

    if (!speedState.isSpeeding) {
      if (aboveThreshold) {
        if (!speedState.speedingStart) {
          speedState.speedingStart = currentTimestamp;
          speedState.speedingStartLat = message.lat ?? undefined;
          speedState.speedingStartLon = message.lon ?? undefined;
          speedState.speedingStartSpeed = currentSpeed;
          speedState.maxSpeed = currentSpeed;
        } else if (currentSpeed > speedState.maxSpeed) {
          speedState.maxSpeed = currentSpeed;
        }

        const speedingDurationMs = currentTimestamp.getTime() - speedState.speedingStart.getTime();

        if (speedingDurationMs >= minSpeedingDurationMs) {
          const startSpeed = speedState.speedingStartSpeed ?? currentSpeed;
          events.push(
            this.createEvent(
              vehicleId,
              'SPEEDING_START',
              speedState.speedingStart,
              {
                speed: startSpeed,
                threshold,
                excessSpeed: Math.round((startSpeed - threshold) * 10) / 10,
              },
              {
                lat: speedState.speedingStartLat,
                lon: speedState.speedingStartLon,
              }
            )
          );

          speedState.isSpeeding = true;
        }
      } else {
        speedState.speedingStart = undefined;
        speedState.speedingStartLat = undefined;
        speedState.speedingStartLon = undefined;
        speedState.speedingStartSpeed = undefined;
        speedState.maxSpeed = 0;
      }
    } else {
      if (aboveThreshold) {
        if (currentSpeed > speedState.maxSpeed) {
          speedState.maxSpeed = currentSpeed;
        }
      } else if (speedState.speedingStart) {
        const speedingDurationMs = currentTimestamp.getTime() - speedState.speedingStart.getTime();

        if (speedingDurationMs >= minSpeedingDurationMs) {
          events.push(
            this.createEvent(
              vehicleId,
              'SPEEDING_END',
              currentTimestamp, // Use END timestamp as main event time
              {
                duration: Math.round(speedingDurationMs / 1000), // Store in seconds
                maxSpeed: speedState.maxSpeed,
                threshold,
                maxExcessSpeed: Math.round((speedState.maxSpeed - threshold) * 10) / 10,
                endSpeed: currentSpeed,
                startTimestamp: speedState.speedingStart?.toISOString(), // Store start time in data
                // Where it dropped back under the limit. The event's own
                // position is where it went over, so these two are what turn
                // "112 km/h for four minutes" into a stretch of road.
                endLat: message.lat ?? undefined,
                endLon: message.lon ?? undefined,
              },
              {
                lat: speedState.speedingStartLat,
                lon: speedState.speedingStartLon,
              }
            )
          );
        }

        speedState.isSpeeding = false;
        speedState.speedingStart = undefined;
        speedState.speedingStartLat = undefined;
        speedState.speedingStartLon = undefined;
        speedState.speedingStartSpeed = undefined;
        speedState.maxSpeed = 0;
      }
    }

    return {
      newState: speedState,
      events,
    };
  }

  /**
   * Set speed threshold for a vehicle
   */
  setThreshold(state: SpeedState, threshold: number): SpeedState {
    return {
      ...state,
      speedingThreshold: threshold,
    };
  }
}

export const speedCalculator = new SpeedCalculator();
