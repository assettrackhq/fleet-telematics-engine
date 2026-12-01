import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { CalculatorResult, Event, FuelState } from '../../../types/index.js';
import { BaseCalculator } from '../../BaseCalculator.js';
import { getSmoothedLevel, steepestStepDown } from '../../fuelLevels.js';

/**
 * FuelCalculator as it was before the fuel module (#114), with its constants,
 * kept only so `fuelDefaults.test.ts` can prove the default settings detect
 * exactly what this did. Logic transcribed from FuelCalculator.ts and
 * fuelEvents.ts at 26302ce8; comments dropped. Do not use elsewhere.
 */
export class LegacyFuelCalculator extends BaseCalculator {
  readonly name = 'fuel';
  private readonly MIN_FILL_LITERS = 5;
  private readonly MIN_DRAIN_LITERS = 5;
  private readonly DRAIN_TIME_THRESHOLD_MS = 5 * 60 * 1000;
  private readonly HISTORY_SIZE = 10;
  private readonly NOISE_FILTER_LITERS = 2;
  private readonly MAX_DRAIN_LITERS = 200;
  private readonly MAX_DRAIN_RATE_LPS = 1.0;
  private readonly MOVING_SPEED_KMH = 5;
  private readonly EVENT_COOLDOWN_MS = 10 * 60 * 1000;

  getInitialState(): FuelState {
    return { fuelHistory: [], lastDrainEventTime: undefined, lastFillEventTime: undefined };
  }

  process(message: NormalizedMessage, vehicleId: string, state: Record<string, unknown>) {
    const s = state as FuelState;
    const events: Event[] = [];
    const done = (): CalculatorResult => ({ newState: s, events });
    const stamp = (level: number, at: Date) => {
      s.lastFuelLevel = level;
      s.lastTimestamp = at;
    };
    const fuel = message.fuelLevel;
    const now = message.timestamp;
    if (fuel === null || fuel === undefined) return done();

    s.fuelHistory.push({ level: fuel, timestamp: now });
    if (s.fuelHistory.length > this.HISTORY_SIZE) s.fuelHistory.shift();
    if (s.fuelHistory.length < 2) {
      stamp(fuel, now);
      return done();
    }

    const prevWindow =
      s.fuelHistory.slice(-6, -3).length > 0
        ? s.fuelHistory.slice(-6, -3)
        : s.fuelHistory.slice(0, -3);
    const cur = getSmoothedLevel(s.fuelHistory.slice(-3));
    const prev = getSmoothedLevel(prevWindow);
    const steepest = steepestStepDown(s.fuelHistory, (v) => this.toDate(v));
    if (cur === null || prev === null) {
      stamp(fuel, now);
      return done();
    }
    const change = cur - prev;
    if (Math.abs(change) < this.NOISE_FILTER_LITERS) {
      stamp(fuel, now);
      return done();
    }
    const where = { lat: message.lat ?? undefined, lon: message.lon ?? undefined };
    const r1 = (n: number) => Math.round(n * 10) / 10;

    if (change >= this.MIN_FILL_LITERS) {
      if (change > this.MAX_DRAIN_LITERS) {
        stamp(fuel, now);
        return done();
      }
      const since = s.lastFillEventTime ? now.getTime() - s.lastFillEventTime.getTime() : Infinity;
      if (since >= this.EVENT_COOLDOWN_MS) {
        s.lastFillEventTime = now;
        const data = {
          previousLevel: r1(prev),
          newLevel: r1(cur),
          fillAmount: r1(change),
          ignition: message.ignition,
        };
        events.push(this.createEvent(vehicleId, 'FUEL_FILL', now, data, where));
      }
    }

    if (change <= -this.MIN_DRAIN_LITERS) {
      const amount = Math.abs(change);
      if (amount > this.MAX_DRAIN_LITERS) {
        stamp(fuel, now);
        return done();
      }
      const since = s.lastDrainEventTime
        ? now.getTime() - s.lastDrainEventTime.getTime()
        : Infinity;
      if (since < this.EVENT_COOLDOWN_MS) {
        stamp(fuel, now);
        return done();
      }
      const gap = s.lastTimestamp ? now.getTime() - s.lastTimestamp.getTime() : 0;
      const sudden = gap < this.DRAIN_TIME_THRESHOLD_MS;
      const tooFast = steepest !== null && steepest.rateLps > this.MAX_DRAIN_RATE_LPS;
      const moving = (message.speed ?? 0) > this.MOVING_SPEED_KMH;
      if (sudden && (tooFast || moving)) {
        stamp(fuel, now);
        return done();
      }
      if (sudden) {
        s.lastDrainEventTime = now;
        const data = {
          previousLevel: r1(prev),
          newLevel: r1(cur),
          drainAmount: r1(amount),
          drainType: 'sudden',
          drainRateLps: steepest ? Math.round(steepest.rateLps * 100) / 100 : null,
          steepestStepLiters: steepest ? r1(steepest.litres) : null,
          speed: message.speed ?? null,
          ignition: message.ignition,
          timeSinceLastReading: gap,
        };
        events.push(this.createEvent(vehicleId, 'FUEL_DRAIN', now, data, where));
      }
    }

    stamp(fuel, now);
    return done();
  }
}
