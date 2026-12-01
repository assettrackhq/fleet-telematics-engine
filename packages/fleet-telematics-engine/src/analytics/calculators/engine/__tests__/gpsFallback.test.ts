import { beforeEach, describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../../ingest/index.js';
import type { EngineContext } from '../../../context.js';
import { BUILTIN_CALCULATORS } from '../builtins.js';
import { IntervalEngine } from '../IntervalEngine.js';
import { fakeJobContext } from './fakeContext.js';

/**
 * The GPS harsh fallback through the engine itself: what reaches
 * `Activity` when the webhook delivers a vehicle's messages one batch at a
 * time, and when the vehicle has an accelerometer of its own.
 *
 * Only the ports are faked — profiles, sensor mappings and state (an
 * in-memory map that round-trips JSON, as Redis does).
 */

let definitions = new Map<string, Record<string, unknown>>();

function message(at: string, speed: number): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date(at),
    lat: 59.33,
    lon: 18.06,
    altitude: 0,
    speed,
    course: 0,
    satellites: 8,
    hdop: 1,
    positionValid: true,
    ignition: true,
    movement: null,
    gsmSignal: 20,
    batteryVoltage: 4,
    externalVoltage: 13,
    fuelLevel: 50,
    mileage: 1000,
    rawData: {},
  };
}

const at = (seconds: number) => new Date(Date.UTC(2026, 7, 26, 10, 0, seconds)).toISOString();

function fakeEngineContext() {
  const { ctx, written } = fakeJobContext({
    profiles: async (_kind, ids) => {
      const config = { 'harsh-braking': BUILTIN_CALCULATORS['harsh-braking'] };
      return new Map(ids.map((id) => [id, { config, maxVersion: 1 }])) as never;
    },
    sensorDefinitions: async () => definitions as never,
  });
  return { ctx: ctx as EngineContext, written };
}

/** Each message its own webhook, each webhook a fresh engine. */
async function oneByOne(ctx: EngineContext, speeds: number[]) {
  for (const [i, speed] of speeds.entries()) {
    await new IntervalEngine(ctx).process([
      { vehicleId: 'v1', organizationId: 'o1', messages: [message(at(i), speed)] },
    ]);
  }
}

describe('IntervalEngine GPS harsh fallback', () => {
  beforeEach(() => {
    definitions = new Map();
  });

  it('detects across single-message batches', async () => {
    const { ctx, written } = fakeEngineContext();
    // 60 → 50 km/h in a second: 2.8 m/s², past the 1.8 braking line.
    await oneByOne(ctx, [60, 50]);
    expect(written.map((r) => r.type)).toEqual(['harsh-braking']);
  });

  it('writes one row for a seven-second brake at 1 Hz', async () => {
    const { ctx, written } = fakeEngineContext();
    await oneByOne(ctx, [90, 80, 70, 60, 50, 40, 30, 20]);
    expect(written).toHaveLength(1);
    expect(written[0].begin.toISOString()).toBe(at(1));
  });

  it('stands down for a vehicle with a harsh sensor, even on messages without it', async () => {
    definitions = new Map([
      ['v1', { harshEvent: { type: 'measurement', sources: ['io_253'], scale: 1, offset: 0 } }],
    ]);
    const { ctx, written } = fakeEngineContext();
    await oneByOne(ctx, [60, 50]);
    expect(written).toEqual([]);
  });
});
