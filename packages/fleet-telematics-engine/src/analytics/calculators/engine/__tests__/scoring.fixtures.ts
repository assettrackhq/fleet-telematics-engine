import type { NormalizedMessage } from '../../../../ingest/index.js';
import { CalculatorRunner, type CalculatorState } from '../runner.js';
import { calculatorSchema } from '../schema.js';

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

export const SCORING = {
  criterion: 'speeding',
  value: { counter: 'maxExcess', unit: 'kmh' },
  tiers: [
    { minValue: 0, weight: 1, severity: 'LOW' },
    { minValue: 20, weight: 3, severity: 'MEDIUM' },
    { minValue: 40, weight: 6, severity: 'HIGH' },
  ],
} as const;

export function speedingRunner() {
  return new CalculatorRunner(
    calculatorSchema.parse({
      slug: 'speeding',
      severity: 'HIGH',
      selectors: [{ type: 'expression', expr: '$speed > 90' }],
      behavior: { minActiveS: 0, maxInactiveS: 0, minDurationS: 0 },
      counters: [
        { type: 'duration', as: 'duration' },
        { type: 'excess', sensor: 'speed', threshold: 90, as: 'maxExcess' },
      ],
      scoring: {
        criterion: 'speeding',
        value: { counter: 'maxExcess', unit: 'kmh' },
        tiers: [
          { minValue: 0, weight: 1, severity: 'LOW' },
          { minValue: 20, weight: 3, severity: 'MEDIUM' },
          { minValue: 40, weight: 6, severity: 'HIGH' },
        ],
      },
    })
  );
}

const CONTEXT = { geofences: [], open: new Set<string>() };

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
