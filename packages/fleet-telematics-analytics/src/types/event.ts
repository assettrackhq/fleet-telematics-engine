
import type { EcoBreakdown } from './ecodriving.js';

/** A free-form slug such as `TRIP_START`; the application owns the list. */
export type EventType = string;

export interface Event {
  id?: string;
  vehicleId: string;
  type: EventType;
  timestamp: Date;
  endTimestamp?: Date;
  lat?: number;
  lon?: number;
  data: Record<string, unknown>;
  /**
   * Eco-driving score (0–100) for TRIP_END events. Populated at ingest time by
   * the EcoDrivingCalculator and persisted onto Event.ecoScore. Undefined for
   * all other event types.
   */
  ecoScore?: number;
  /** Detailed eco-score breakdown, persisted onto Event.ecoBreakdown. */
  ecoBreakdown?: EcoBreakdown;
}

export interface CalculatorResult {
  newState: Record<string, unknown>;
  events: Event[];
}
