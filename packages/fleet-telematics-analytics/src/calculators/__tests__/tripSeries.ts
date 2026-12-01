import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { Event } from '../../types/index.js';
import type { BaseCalculator } from '../BaseCalculator.js';
import { makeMessage } from './helpers.js';

/**
 * Long, mixed trip telemetry for equivalence tests (#115): a day of a unit's
 * life at ten-second intervals, built from a seeded generator so a failure
 * reproduces. Every situation the trip rules turn on appears — parking with
 * the ignition off, idling, city crawling below the threshold, motorway
 * driving, GPS drift at zero speed, ignition flicker on the move, stretches
 * with no speed and only the tracker's movement flag, lost fixes, silences of
 * minutes, and the odd message out of order.
 */

const T0 = Date.UTC(2026, 9, 1, 6, 0, 0);

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

type Phase = 'parked' | 'idle' | 'crawl' | 'drive' | 'drift' | 'flicker' | 'flagOnly' | 'gap';
const PHASES: Phase[] = ['parked', 'idle', 'crawl', 'drive', 'drift', 'flicker', 'flagOnly', 'gap'];

export interface SeriesOptions {
  /** A trailer's tracker has no ignition: every message carries null. */
  ignition: boolean;
}

export function mixedTripSeries(
  seed: number,
  phases: number,
  { ignition }: SeriesOptions
): NormalizedMessage[] {
  const rnd = random(seed);
  const messages: NormalizedMessage[] = [];
  let t = T0;
  let lat = 59.33;
  let lon = 18.06;

  const push = (over: Partial<NormalizedMessage>) => {
    messages.push(
      makeMessage({
        timestamp: new Date(t),
        lat,
        lon,
        ...over,
        ignition: ignition ? (over.ignition ?? false) : null,
      })
    );
  };

  for (let p = 0; p < phases; p++) {
    const phase = PHASES[Math.floor(rnd() * PHASES.length)];
    const count = 3 + Math.floor(rnd() * 90);
    for (let i = 0; i < count; i++) {
      t += 10_000;
      switch (phase) {
        case 'parked':
          push({ speed: 0, ignition: false });
          break;
        case 'idle':
          push({ speed: 0, ignition: true });
          break;
        case 'crawl': {
          const speed = Math.round(rnd() * 6);
          lat += speed * 0.0000028;
          push({ speed, ignition: true });
          break;
        }
        case 'drive': {
          const speed = 30 + Math.round(rnd() * 70);
          lat += speed * 0.0000025;
          lon += speed * 0.0000012;
          // Now and then a fix is lost.
          push(
            rnd() < 0.05
              ? { speed, ignition: true, positionValid: false }
              : { speed, ignition: true }
          );
          break;
        }
        case 'drift':
          push({ speed: 0, ignition: true, lat: lat + (rnd() - 0.5) * 0.0004, lon });
          break;
        case 'flicker': {
          const speed = 15 + Math.round(rnd() * 30);
          lat += speed * 0.0000025;
          push({ speed, ignition: rnd() >= 0.3 });
          break;
        }
        case 'flagOnly': {
          const moving = rnd() < 0.7;
          if (moving) lat += 0.0002;
          push({ speed: null, movement: moving, ignition: moving });
          break;
        }
        case 'gap':
          t += Math.floor(rnd() * 20 * 60_000);
          push({ speed: 0, ignition: rnd() < 0.5 });
          break;
      }
      // A message delivered late, behind one already processed.
      if (rnd() < 0.003 && messages.length > 2) {
        const late = messages[messages.length - 2];
        messages.push({ ...late, timestamp: new Date(late.timestamp.getTime() - 5_000) });
      }
    }
  }
  return messages;
}

/** Runs a series through a trip calculator, the profile on the state when given. */
export function runTrips(
  calculator: BaseCalculator,
  messages: NormalizedMessage[],
  profile?: Record<string, unknown>,
  perMessage?: (i: number) => Record<string, unknown>
): Event[] {
  let state: Record<string, unknown> = calculator.getInitialState();
  const events: Event[] = [];
  messages.forEach((message, i) => {
    // As the pipeline does: rehydrated from what Redis kept, profile put back on.
    const input = {
      ...calculator.rehydrateState(JSON.parse(JSON.stringify(state))),
      ...(profile ? { configThresholds: profile } : {}),
      ...(perMessage ? perMessage(i) : {}),
    };
    const result = calculator.process(message, 'vehicle-1', input);
    state = result.newState;
    events.push(...result.events);
  });
  return events;
}

/** What a trip event says, without the parts a fresh object would differ in. */
export function comparable(events: Event[]) {
  return events.map((e) => ({
    type: e.type,
    at: e.timestamp.toISOString(),
    lat: e.lat,
    lon: e.lon,
    data: e.data,
  }));
}
