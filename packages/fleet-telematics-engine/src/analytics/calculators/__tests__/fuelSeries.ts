import type { NormalizedMessage } from '../../../ingest/index.js';
import { DEFAULT_FUEL_PROFILE, type FuelProfile } from '../../analysis-config/fuelProfile.js';
import type { Event } from '../../types/index.js';
import type { BaseCalculator } from '../BaseCalculator.js';
import { FUEL_CONFIG_KEY } from '../FuelCalculator.js';
import { makeMessage } from './helpers.js';

/** Fuel test series: readings ten seconds apart unless a step says otherwise. */

const T0 = Date.UTC(2026, 9, 1, 8, 0, 0);

export interface Reading {
  /** Seconds since T0. */
  at: number;
  fuel: number | null;
  speed?: number;
  ignition?: boolean;
}

export function toMessage(r: Reading): NormalizedMessage {
  return makeMessage({
    timestamp: new Date(T0 + r.at * 1000),
    fuelLevel: r.fuel,
    speed: r.speed ?? 0,
    ignition: r.ignition ?? false,
  });
}

/**
 * Builds a series as a list of levels, each ten seconds after the last.
 * `gap` inserts a longer pause before the next reading.
 */
export class Series {
  readonly readings: Reading[] = [];
  private t = 0;

  constructor(
    private speed = 0,
    private ignition = false
  ) {}

  with(speed: number, ignition: boolean): this {
    this.speed = speed;
    this.ignition = ignition;
    return this;
  }

  levels(...values: number[]): this {
    for (const fuel of values) {
      this.readings.push({ at: this.t, fuel, speed: this.speed, ignition: this.ignition });
      this.t += 10;
    }
    return this;
  }

  steady(level: number, count: number): this {
    return this.levels(...Array.from({ length: count }, () => level));
  }

  /** `count` readings falling (or rising, if `step` is negative) by `step` each. */
  ramp(from: number, step: number, count: number): this {
    return this.levels(...Array.from({ length: count }, (_, i) => from - step * (i + 1)));
  }

  gap(seconds: number): this {
    this.t += seconds - 10;
    return this;
  }
}

/** Every event a calculator raises over the series, carrying state between readings. */
export function runFuel(
  calculator: BaseCalculator,
  readings: Reading[],
  profile?: Partial<FuelProfile>
): Event[] {
  let state: Record<string, unknown> = calculator.getInitialState();
  const events: Event[] = [];
  const config = profile ? { ...DEFAULT_FUEL_PROFILE, ...profile } : undefined;
  for (const reading of readings) {
    const input = config ? { ...state, [FUEL_CONFIG_KEY]: config } : state;
    const result = calculator.process(toMessage(reading), 'vehicle-1', input);
    events.push(...result.events);
    state = result.newState;
  }
  return events;
}
