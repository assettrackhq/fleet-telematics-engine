import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../../ingest/index.js';
import {
  getAllInitialStates,
  getCalculatorNames,
  type MessageContext,
  processMessagesBatch,
} from '../index.js';

/**
 * Every calculator here is an online state machine, and every one of them used
 * to advance its state for a message older than the one before it — rewinding
 * `lastTimestamp` and `lastSpeed` into the past so the next legitimate message
 * was measured against the wrong interval.
 *
 * The ingestion path sorts each batch, so this only shows up across batches:
 * exactly what happens when a provider flushes a buffer after an outage, and
 * that buffer can hold more than a day of messages.
 */

const BASE = Date.UTC(2026, 7, 25, 9, 0, 0);

function msg(offsetSec: number, speed: number): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date(BASE + offsetSec * 1000),
    lat: -6.8,
    lon: 39.28,
    altitude: 10,
    speed,
    course: 90,
    satellites: 10,
    hdop: 0.8,
    positionValid: true,
    ignition: speed > 0,
    movement: speed > 0,
    gsmSignal: 20,
    batteryVoltage: 12.4,
    externalVoltage: 13.8,
    fuelLevel: 60,
    mileage: 100,
  } as NormalizedMessage;
}

function ctx(m: NormalizedMessage): MessageContext {
  return { message: m, vehicleId: 'veh-1', organizationId: 'org-1', deviceKey: 'veh-1' };
}

function freshStates() {
  const states = new Map<string, Map<string, Record<string, unknown>>>();
  const device = new Map<string, Record<string, unknown>>();
  for (const [name, state] of Object.entries(getAllInitialStates())) device.set(name, state);
  states.set('veh-1', device);
  return states;
}

/** Feed a batch, then carry its resulting state into the next one, as ingestion does. */
function feed(
  states: Map<string, Map<string, Record<string, unknown>>>,
  messages: NormalizedMessage[]
) {
  const result = processMessagesBatch(messages.map(ctx), states);
  const next = new Map<string, Map<string, Record<string, unknown>>>();
  for (const update of result.stateUpdates) {
    if (!next.has(update.deviceKey)) next.set(update.deviceKey, new Map());
    next.get(update.deviceKey)!.set(update.calculatorName, update.state);
  }
  return { result, next };
}

describe('a message from the past does not rewind the state machines', () => {
  it('is skipped rather than processed', () => {
    const first = feed(freshStates(), [msg(0, 50), msg(30, 55), msg(60, 60)]);

    // Arrives late, belongs before the last one already seen.
    const second = feed(first.next, [msg(45, 5)]);

    const watermark = second.next.get('veh-1')?.get('__watermark') as
      | { lastProcessedMs: number }
      | undefined;
    expect(watermark?.lastProcessedMs).toBe(BASE + 60 * 1000);
    expect(second.result.events).toHaveLength(0);
  });

  it('leaves the newest reading standing, so the next real message measures from it', () => {
    const first = feed(freshStates(), [msg(0, 50), msg(60, 60)]);
    const stale = feed(first.next, [msg(30, 0)]);

    // 60 km/h at t+60 is the newest thing that happened; the stale 0 km/h must
    // not become the reading the next message measures from.
    const harsh = stale.next.get('veh-1')?.get('harsh') as Record<string, unknown>;
    expect(new Date(harsh.lastTimestamp as string).getTime()).toBe(BASE + 60 * 1000);
    expect(harsh.lastSpeed).toBe(60);
  });

  it('still accepts anything newer than the watermark', () => {
    const first = feed(freshStates(), [msg(0, 50), msg(60, 60)]);
    const later = feed(first.next, [msg(90, 65)]);

    const harsh = later.next.get('veh-1')?.get('harsh') as Record<string, unknown>;
    expect(harsh.lastSpeed).toBe(65);
  });

  it('rejects an exact repeat of the newest timestamp', () => {
    // Dedupe upstream keys on (ident, timestamp) and would drop this, but the
    // guard must not depend on that having happened.
    const first = feed(freshStates(), [msg(0, 50), msg(60, 60)]);
    const repeat = feed(first.next, [msg(60, 10)]);

    const harsh = repeat.next.get('veh-1')?.get('harsh') as Record<string, unknown>;
    expect(harsh.lastSpeed).toBe(60);
  });

  it('prefetches the watermark, or the guard never sees one', () => {
    // Reading state for the calculators alone would leave the watermark unread
    // on every batch, and the guard would only ever protect within a batch —
    // which the ingestion sort already does.
    expect(getCalculatorNames()).toContain('__watermark');
  });

  it('keeps one device out of another vehicle state', () => {
    const states = freshStates();
    const other = new Map<string, Record<string, unknown>>();
    for (const [name, state] of Object.entries(getAllInitialStates())) other.set(name, state);
    states.set('veh-2', other);

    const result = processMessagesBatch(
      [
        { ...ctx(msg(60, 60)), vehicleId: 'veh-1', deviceKey: 'veh-1' },
        { ...ctx(msg(30, 30)), vehicleId: 'veh-2', deviceKey: 'veh-2' },
      ],
      states
    );

    // veh-2's message is older than veh-1's, and must still be processed.
    const veh2 = result.stateUpdates.find(
      (u) => u.deviceKey === 'veh-2' && u.calculatorName === '__watermark'
    );
    const veh2State = veh2?.state as { lastProcessedMs: number } | undefined;
    expect(veh2State?.lastProcessedMs).toBe(BASE + 30 * 1000);
  });
});
