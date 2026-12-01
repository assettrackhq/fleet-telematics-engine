import { describe, expect, it } from 'vitest';
import { previewSensor } from '../preview.js';
import type { SensorRow } from '../types.js';

const BASE = {
  timestamp: 1760000000,
  ident: 'x',
  'position.latitude': 50,
  'position.longitude': 20,
};

const row = (type: string, parameter: string, extra: Partial<SensorRow> = {}): SensorRow => ({
  id: 'draft',
  type,
  name: 'S',
  index: 1,
  parameter,
  unit: null,
  calculationTable: [],
  lowerBound: null,
  upperBound: null,
  minValue: null,
  maxValue: null,
  validatorId: null,
  config: {},
  ...extra,
});

/** The preview shows the raw parameter beside the converted value (#192). */
describe('sensor preview raw value', () => {
  it('shows what the message carries before the sensor scales it', () => {
    const draft = row('temperature', 'io.45', { config: { scale: 0.1 } });
    const [reading] = previewSensor([], draft, [{ ...BASE, 'io.45': 52 }]);
    expect(reading).toMatchObject({ raw: 52, converted: false });
    expect(reading.value).toBeCloseTo(5.2);
  });

  it('flags a typed field of a stored message as already converted', () => {
    const draft = row('speed', 'position.speed');
    const message = { ...BASE, 'position.speed': 40 };
    expect(previewSensor([], draft, [message], true)[0]).toMatchObject({
      raw: 40,
      converted: true,
    });
    expect(previewSensor([], draft, [message], false)[0]).toMatchObject({ converted: false });
  });
});
