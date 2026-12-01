import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, IdleState } from '../types/index.js';
import { BaseCalculator } from './BaseCalculator.js';

// Extended state interface with config injection support
interface IdleStateWithConfig extends IdleState {
  configMinDuration?: number;
}

/**
 * IdleCalculator
 *
 * Detects idle events based on ignition state and speed threshold.
 *
 * Events generated:
 * - IDLE_START: When vehicle is stationary with ignition on for the idle timeout
 * - IDLE_END: When vehicle starts moving or ignition turns off
 */
export class IdleCalculator extends BaseCalculator {
  readonly name = 'idle';

  private readonly SPEED_THRESHOLD = 5; // km/h
  private readonly IDLE_MIN_DURATION_MS = 5 * 60 * 1000; // 5 minutes

  getInitialState(): Record<string, unknown> {
    return { isIdle: false };
  }

  rehydrateState(state: Record<string, unknown>): Record<string, unknown> {
    const s = state as IdleStateWithConfig;
    return {
      ...s,
      idleStart: this.toDate(s.idleStart),
      lastTimestamp: this.toDate(s.lastTimestamp),
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const idleState = state as IdleStateWithConfig;
    const events: Event[] = [];

    const currentSpeed = message.speed;
    const currentTimestamp = message.timestamp;
    const ignitionOn = message.ignition === true;
    const ignitionOff = message.ignition === false;

    if (idleState.lastTimestamp && currentTimestamp.getTime() < idleState.lastTimestamp.getTime()) {
      return { newState: idleState, events };
    }

    // Use config from state if available, fallback to defaults
    const minDurationMs = idleState.configMinDuration ?? this.IDLE_MIN_DURATION_MS;

    const movement = this.resolveMovement(currentSpeed, message.movement, this.SPEED_THRESHOLD);
    const isMoving = movement === true;

    if (!idleState.isIdle) {
      if (ignitionOn && movement === false) {
        if (!idleState.idleStart) {
          idleState.idleStart = currentTimestamp;
          idleState.idleStartLat = message.lat ?? undefined;
          idleState.idleStartLon = message.lon ?? undefined;
        }

        const idleDuration = currentTimestamp.getTime() - idleState.idleStart.getTime();
        if (idleDuration >= minDurationMs) {
          events.push(
            this.createEvent(
              vehicleId,
              'IDLE_START',
              idleState.idleStart,
              { threshold: this.SPEED_THRESHOLD },
              {
                lat: idleState.idleStartLat,
                lon: idleState.idleStartLon,
              }
            )
          );
          idleState.isIdle = true;
        }
      } else if (ignitionOff || movement === true) {
        idleState.idleStart = undefined;
        idleState.idleStartLat = undefined;
        idleState.idleStartLon = undefined;
      }
    } else if (ignitionOff || isMoving) {
      const idleStart = idleState.idleStart ?? currentTimestamp;
      const idleDurationMs = currentTimestamp.getTime() - idleStart.getTime();

      if (idleDurationMs > 0) {
        events.push(
          this.createEvent(
            vehicleId,
            'IDLE_END',
            currentTimestamp, // Use END timestamp as main event time
            {
              duration: Math.round(idleDurationMs / 1000), // Store in seconds
              startTimestamp: idleStart.toISOString(), // Store start time in data for reference
              // Where it stopped idling. The event's own position is where it
              // started, so without these a span has one end: the timeline can
              // say an hour passed but not that the vehicle was moved during
              // it, which is the difference between a delivery and a theft.
              endLat: message.lat ?? undefined,
              endLon: message.lon ?? undefined,
            },
            {
              lat: idleState.idleStartLat,
              lon: idleState.idleStartLon,
            }
          )
        );
      }

      idleState.isIdle = false;
      idleState.idleStart = undefined;
      idleState.idleStartLat = undefined;
      idleState.idleStartLon = undefined;
    }

    idleState.lastTimestamp = currentTimestamp;

    return { newState: idleState, events };
  }

  private resolveMovement(
    speed: number | null | undefined,
    movement: boolean | null,
    threshold: number
  ): boolean | null {
    if (typeof speed === 'number') {
      return speed >= threshold;
    }
    if (typeof movement === 'boolean') {
      return movement;
    }
    return null;
  }
}

export const idleCalculator = new IdleCalculator();
