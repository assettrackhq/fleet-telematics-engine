import type { NormalizedMessage } from 'fleet-telematics-ingest';
import { describe, expect, it } from 'vitest';
import { FuelCalculator } from '../FuelCalculator.js';

/**
 * Every FUEL_DRAIN a truck fleet produced in one day was physically
 * impossible as a theft. All thirteen of them, gap in seconds against litres
 * claimed:
 *
 *   2s/42.9L   6s/53.0L   6s/6.1L   10s/5.0L   12s/5.4L   12s/7.4L
 *   16s/9.5L   22s/5.5L   26s/5.5L  58s/11.0L  60s/28.8L  60s/5.5L  60s/6.2L
 *
 * The first is 21 litres a second. A forecourt pump manages about 0.7. Every
 * one of them also arrived with the engine running, on tanks of 224–465 L —
 * a float sensor moving, on a vehicle in traffic.
 *
 * An alert that is wrong thirteen times out of thirteen does not merely fail to
 * find theft; it trains whoever reads it to close the tab.
 */

const calc = new FuelCalculator();
const BASE = Date.UTC(2026, 7, 25, 12, 0, 0);

function reading(offsetSec: number, fuel: number, speed: number): NormalizedMessage {
  return {
    ident: 'truck-1',
    timestamp: new Date(BASE + offsetSec * 1000),
    lat: -6.8,
    lon: 39.28,
    altitude: 10,
    speed,
    course: 90,
    satellites: 10,
    hdop: 0.8,
    positionValid: true,
    ignition: true,
    movement: speed > 0,
    gsmSignal: 20,
    batteryVoltage: 12.4,
    externalVoltage: 13.8,
    fuelLevel: fuel,
    mileage: 100,
  } as NormalizedMessage;
}

/**
 * Feed readings in order, carrying state, and collect every event raised.
 *
 * The calculator compares an average of three readings against the three
 * before them, so a scenario needs six to say anything at all. `steady`
 * supplies the level-flat prelude.
 */
function steady(level: number, speed: number, count = 4, everySec = 10): NormalizedMessage[] {
  return Array.from({ length: count }, (_, i) => reading(-((count - i) * everySec), level, speed));
}

function run(readings: NormalizedMessage[]) {
  let state: Record<string, unknown> = calc.getInitialState();
  const events = [];
  for (const message of readings) {
    const result = calc.process(message, 'veh-1', state);
    state = result.newState;
    events.push(...result.events);
  }
  return events;
}

describe('fuel drain plausibility', () => {
  it('ignores a drop faster than fuel can physically leave a tank', () => {
    // 42.9 L in 2 seconds — the worst real one.
    const events = run([...steady(269, 30), reading(0, 226.1, 30), reading(2, 226.1, 30)]);
    expect(events.filter((e) => e.type === 'FUEL_DRAIN')).toHaveLength(0);
  });

  it('ignores a plausible-looking drop while the vehicle is under way', () => {
    // 5.5 L over 22 s is 0.25 L/s — a rate a pump could manage, but nobody is
    // siphoning a truck doing 40 km/h.
    const events = run([...steady(281, 40), reading(0, 275.5, 38), reading(22, 275.5, 38)]);
    expect(events.filter((e) => e.type === 'FUEL_DRAIN')).toHaveLength(0);
  });

  it('still reports a believable drain from a standing vehicle', () => {
    // 20 L gone while stationary, and it stays gone — which is what separates a
    // drain from a sensor swing. The reported amount is the smoothed delta, so
    // the level has to hold for the window to see the full 20.
    const events = run([
      ...steady(300, 0, 4, 30),
      reading(0, 280, 0),
      reading(30, 280, 0),
      reading(60, 280, 0),
    ]);
    const drains = events.filter((e) => e.type === 'FUEL_DRAIN');
    expect(drains).toHaveLength(1);
    expect(drains[0].data.drainAmount as number).toBeGreaterThan(5);
  });

  it('counts an idling engine as standing, because theft happens there too', () => {
    const events = run([...steady(300, 0, 4, 30), reading(0, 285, 0), reading(90, 285, 0)]);
    expect(events.filter((e) => e.type === 'FUEL_DRAIN')).toHaveLength(1);
  });

  it('records the rate and the speed it judged on', () => {
    // Whoever reviews the alert should be able to see why it was raised
    // without rebuilding the arithmetic.
    const events = run([
      ...steady(300, 0, 4, 30),
      reading(0, 280, 0),
      reading(30, 280, 0),
      reading(60, 280, 0),
    ]);
    const drain = events.find((e) => e.type === 'FUEL_DRAIN')!;
    // Rate is measured over the span the smoothed change actually covers, not
    // the gap to the last message — that confusion is what this fix removed.
    expect(drain.data.drainRateLps as number).toBeGreaterThan(0);
    expect(drain.data.drainRateLps as number).toBeLessThanOrEqual(1.0);
    expect(drain.data.speed).toBe(0);
  });

  it('leaves refuelling alone', () => {
    const events = run([...steady(100, 0, 4, 30), reading(0, 300, 0), reading(120, 300, 0)]);
    expect(events.filter((e) => e.type === 'FUEL_FILL')).toHaveLength(1);
  });

  it('rejects every drain the fleet actually produced', () => {
    // The thirteen measured above, each as its own vehicle so no cooldown
    // masks the result.
    const measured: Array<[number, number, number]> = [
      [2, 42.9, 30],
      [6, 53.0, 25],
      [6, 6.1, 45],
      [10, 5.0, 20],
      [12, 5.4, 35],
      [12, 7.4, 30],
      [16, 9.5, 28],
      [22, 5.5, 40],
      [26, 5.5, 33],
      [58, 11.0, 22],
      [60, 28.8, 18],
      [60, 5.5, 26],
      [60, 6.2, 31],
    ];
    for (const [gap, litres, speed] of measured) {
      const events = run([
        ...steady(400, speed),
        reading(0, 400 - litres, speed),
        reading(gap, 400 - litres, speed),
      ]);
      expect(
        events.filter((e) => e.type === 'FUEL_DRAIN'),
        `${litres} L in ${gap}s at ${speed} km/h`
      ).toHaveLength(0);
    }
  });
});
