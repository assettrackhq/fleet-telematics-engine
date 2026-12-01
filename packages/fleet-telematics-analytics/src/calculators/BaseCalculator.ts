import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event } from '../types/index.js';

/**
 * Base class for all calculators.
 *
 * Calculators process telemetry messages and generate events
 * based on state changes (trips, speeding, fuel changes, etc.)
 */
export abstract class BaseCalculator {
  abstract readonly name: string;

  /**
   * Rehydrate state from Redis (convert ISO strings back to Date objects)
   * Override in subclass with specific date fields
   */
  rehydrateState(state: Record<string, unknown>): Record<string, unknown> {
    return state;
  }

  /**
   * Convert ISO string to Date if needed
   */
  protected toDate(value: unknown): Date | undefined {
    if (!value) return undefined;
    if (value instanceof Date) return value;
    if (typeof value === 'string') return new Date(value);
    if (typeof value === 'number') return new Date(value);
    return undefined;
  }

  /**
   * Process a telemetry message and return events + new state.
   *
   * `priorEvents` carries the events emitted by calculators that ran EARLIER in
   * the registry for the SAME message. Most calculators ignore it; the
   * EcoDrivingCalculator uses it to reuse already-emitted harsh / trip events
   * instead of re-detecting them. It MUST NOT be mutated except to decorate a
   * TRIP_END event with eco fields.
   */
  abstract process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>,
    priorEvents?: Event[]
  ): CalculatorResult;

  /**
   * Get initial state for a new device
   */
  abstract getInitialState(): Record<string, unknown>;

  /**
   * Calculate distance between two points using Haversine formula
   */
  protected calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) *
        Math.cos(this.toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Convert degrees to radians
   */
  protected toRad(deg: number): number {
    return deg * (Math.PI / 180);
  }

  /**
   * Calculate average of an array
   */
  protected average(arr: number[]): number {
    if (arr.length === 0) return 0;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
  }

  /**
   * Create an event object
   */
  protected createEvent(
    vehicleId: string,
    type: Event['type'],
    timestamp: Date,
    data: Record<string, unknown>,
    options: {
      endTimestamp?: Date;
      lat?: number;
      lon?: number;
    } = {}
  ): Event {
    return {
      vehicleId,
      type,
      timestamp,
      endTimestamp: options.endTimestamp,
      lat: options.lat,
      lon: options.lon,
      data,
    };
  }

  /**
   * Check if position is valid
   */
  protected isValidPosition(message: NormalizedMessage): boolean {
    return (
      message.lat !== null &&
      message.lon !== null &&
      message.positionValid &&
      message.lat !== 0 &&
      message.lon !== 0
    );
  }
}
