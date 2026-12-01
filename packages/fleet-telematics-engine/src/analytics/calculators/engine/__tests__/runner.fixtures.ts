import type { NormalizedMessage } from '../../../../ingest/index.js';
import { CalculatorRunner, type CalculatorState } from '../runner.js';
import { calculatorSchema } from '../schema.js';

/**
 * Each behaviour parameter exists because the version without it is wrong in a
 * specific way. These are those ways.
 */

export function message(at: string, overrides: Partial<NormalizedMessage> = {}): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date(at),
    lat: 59.33,
    lon: 18.06,
    altitude: 0,
    speed: 0,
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
    ...overrides,
  };
}

export function runner(overrides: Record<string, unknown> = {}) {
  return new CalculatorRunner(
    calculatorSchema.parse({
      slug: 'speeding',
      severity: 'HIGH',
      selectors: [{ type: 'expression', expr: '$speed > 90' }],
      counters: [
        { type: 'duration', as: 'duration' },
        { type: 'parameter', sensor: 'speed', method: 'max', as: 'maxSpeed' },
      ],
      ...overrides,
    })
  );
}

export const CONTEXT = { geofences: [], open: new Set<string>() };

/** Feeds messages in order, threading the state as the engine would. */
export function run(calc: CalculatorRunner, messages: NormalizedMessage[]) {
  let state: CalculatorState = {};
  const closed = [];
  for (const m of messages) {
    const result = calc.process(m, state, CONTEXT);
    state = result.state;
    closed.push(...result.closed);
  }
  return { state, closed };
}
