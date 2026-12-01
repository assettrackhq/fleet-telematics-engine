import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { Event } from '../../types/index.js';
import { DEFAULT_FUEL_PROFILE, type FuelProfile } from '../../analysis-config/fuelProfile.js';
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

/** What two runs are compared on: everything but the generated id. */
export const comparable = (events: Event[]) =>
  events.map((e) => ({
    type: e.type,
    timestamp: e.timestamp.toISOString(),
    data: e.data,
    lat: e.lat,
    lon: e.lon,
  }));

/**
 * A long, mixed day of telemetry from a seeded generator: driving with a
 * noisy float, parking, refuelling, siphoning, sloshing swings, silent gaps
 * and missing readings — every branch the detectors have.
 */
export function mixedSeries(seed: number, phases: number): Reading[] {
  let x = seed;
  const rand = () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
  const between = (a: number, b: number) => a + rand() * (b - a);
  const readings: Reading[] = [];
  let t = 0;
  let level = 300;
  const push = (speed: number, ignition: boolean, dt = 10, noise = 1.5) => {
    t += dt;
    const fuel = rand() < 0.02 ? null : level + between(-noise, noise);
    readings.push({ at: t, fuel, speed, ignition });
  };

  for (let p = 0; p < phases; p++) {
    const kind = Math.floor(rand() * 7);
    const n = 3 + Math.floor(rand() * 40);
    for (let i = 0; i < n; i++) {
      if (kind === 0) {
        level = Math.max(20, level - between(0, 0.15));
        push(between(30, 90), true);
      } else if (kind === 1) push(0, rand() < 0.5, rand() < 0.1 ? between(200, 900) : 10);
      else if (kind === 2 && i < 8) {
        level = Math.min(600, level + between(3, 15));
        push(0, rand() < 0.5, 10, 0.5);
      } else if (kind === 3 && i < 10) {
        level = Math.max(20, level - between(1, 3));
        push(rand() < 0.8 ? 0 : between(3, 12), rand() < 0.3);
      } else if (kind === 4 && i < 2) {
        push(between(0, 40), true, between(2, 60), 45);
      } else if (kind === 5 && i === 0) {
        level = Math.max(20, level - between(5, 40));
        push(0, false, between(20, 700));
      } else push(rand() < 0.5 ? 0 : between(0, 80), rand() < 0.7);
    }
  }
  return readings;
}
