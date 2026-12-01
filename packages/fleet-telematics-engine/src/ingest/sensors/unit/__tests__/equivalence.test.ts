import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildNormalizedMessage } from '../../../normalizer/formatters.js';
import type { FlespiMessage } from '../../../types.js';
import { sensorReader } from '../../index.js';
import { compileSensors } from '../compile.js';
import { resolveUnitSensors } from '../resolve.js';
import { applyChannelRules } from '../rules.js';
import type { SensorRow } from '../types.js';
import { MESSAGES, UNITS } from './fixtures.js';

/** Live values for persisted Sensor rows, captured as expected output. */
interface ExpectedReading {
  fields: unknown[];
  names: string[];
  values: unknown[];
}
// One message per unit, each unit exercising a different sensor mix.
const CASES = JSON.parse(
  readFileSync(new URL('./equivalence.snap', import.meta.url), 'utf8')
) as Array<[number, number, ExpectedReading]>;
const FIELDS = [
  'speed',
  'mileage',
  'fuelLevel',
  'externalVoltage',
  'batteryVoltage',
  'ignition',
  'driverKey',
  'movement',
  'lat',
  'lon',
] as const;

// JSON arrays encode undefined as null. Driver keys have always been optional
// strings (unlike the nullable numeric channels), so restore that fixture value
// before comparing in-memory messages. Keep the captured snapshot unchanged.
const DRIVER_KEY_INDEX = FIELDS.indexOf('driverKey');
for (const [, , reading] of CASES) {
  if (reading.fields[DRIVER_KEY_INDEX] === null) reading.fields[DRIVER_KEY_INDEX] = undefined;
}

describe.each(CASES.map(([u, m, expected]) => ({ unit: UNITS[u], raw: MESSAGES[m], expected })))(
  '$unit.name',
  ({ unit, raw, expected }) => {
    it('keeps the live values', () => {
      const resolved = resolveUnitSensors({
        sensors: unit.sensors,
        device: { deviceType: { protocol: unit.trackerType ?? null } },
      });
      const message = buildNormalizedMessage(raw, resolved.config, '5501', raw.ident);
      if (!message) throw new Error('message did not normalize');
      applyChannelRules(message, resolved.rules, resolved.definitions);
      expect(FIELDS.map((field) => message[field])).toEqual(expected.fields);
      const reader = sensorReader(message, resolved.definitions);
      expect([...reader.names()].sort()).toEqual([...expected.names].sort());
      expect(expected.names.map((name) => reader.read(name))).toEqual(expected.values);
    });
  }
);

describe('checks a sensor adds', () => {
  const rows = (overrides: Partial<SensorRow>): SensorRow[] => [
    {
      id: 'ign',
      type: 'ignition',
      name: 'ignition',
      index: 1,
      parameter: 'engine.ignition.status',
      unit: null,
      calculationTable: [],
      lowerBound: null,
      upperBound: null,
      minValue: null,
      maxValue: null,
      validatorId: null,
      config: {},
    },
    {
      id: 'fuel',
      type: 'fuel_level',
      name: 'fuelLevel',
      index: 1,
      parameter: 'lls',
      unit: 'L',
      calculationTable: [
        { x: 0, y: 0 },
        { x: 1000, y: 100 },
      ],
      lowerBound: null,
      upperBound: null,
      minValue: null,
      maxValue: null,
      validatorId: null,
      config: { type: 'raw' },
      ...overrides,
    },
  ];
  const read = (sensors: SensorRow[], raw: Record<string, unknown>) => {
    const compiled = compileSensors(sensors);
    const message = buildNormalizedMessage(
      { timestamp: 1_760_000_000, ...raw } as FlespiMessage,
      compiled.config,
      '1'
    );
    if (!message) throw new Error('no message');
    applyChannelRules(message, compiled.rules, compiled.definitions);
    return message.fuelLevel;
  };

  it('reads through the calculation table', () => {
    expect(read(rows({}), { lls: 500 })).toBe(50);
  });

  it('reads nothing outside the raw bounds', () => {
    expect(read(rows({ upperBound: 900 }), { lls: 950 })).toBeNull();
  });

  it('reads nothing outside the value range', () => {
    expect(read(rows({ minValue: 10 }), { lls: 50 })).toBeNull();
  });

  it('reads nothing while the validator is off', () => {
    const sensors = rows({ validatorId: 'ign' });
    expect(read(sensors, { lls: 500, 'engine.ignition.status': false })).toBeNull();
    expect(read(sensors, { lls: 500, 'engine.ignition.status': true })).toBe(50);
  });
});
