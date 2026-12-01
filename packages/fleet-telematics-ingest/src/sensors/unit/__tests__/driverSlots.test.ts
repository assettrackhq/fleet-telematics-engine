import { describe, expect, it } from 'vitest';
import { normalizeDriverKey } from '../../../normalizer/transformers.js';
import { sensorReader } from '../../index.js';
import { compileSensors } from '../compile.js';
import type { SensorRow } from '../types.js';

const slot = (index: number, name: string, parameter: string): SensorRow => ({
  id: `s${index}`,
  type: 'driver_id',
  name,
  index,
  parameter,
  unit: null,
  calculationTable: [],
  lowerBound: null,
  upperBound: null,
  minValue: null,
  maxValue: null,
  validatorId: null,
  config: {},
});

const ROWS = [slot(1, 'Driver', 'ibutton'), slot(2, 'Second driver', 'rfid')];

/** Every driver slot is readable in formulas and identifies the driver (#192). */
describe('driver slots', () => {
  const compiled = compileSensors(ROWS, 'teltonika');

  it('the first slot stays the driver key channel; later slots are text definitions', () => {
    expect(compiled.config.driverKey).toMatchObject({ source: 'ibutton', alsoFrom: ['rfid'] });
    expect(compiled.definitions['Second driver']).toMatchObject({
      type: 'text',
      sources: ['rfid'],
    });
    expect(compiled.definitions.Driver).toBeUndefined();
  });

  it('a later slot reads as text in a formula, and an empty card reads null', () => {
    const read = (rawData: Record<string, unknown>) =>
      sensorReader({ rawData } as never, compiled.definitions).read('Second driver');
    expect(read({ rfid: ' 04A1B2 ' })).toBe('04A1B2');
    expect(read({ rfid: 0 })).toBeNull();
  });

  it('the driver key falls to a later slot only when the first is empty', () => {
    const key = (raw: Record<string, unknown>) =>
      normalizeDriverKey({ timestamp: 0, ...raw }, compiled.config);
    expect(key({ ibutton: 'AAA', rfid: 'BBB' })).toBe('AAA');
    expect(key({ ibutton: 0, rfid: 'BBB' })).toBe('BBB');
    expect(key({ ibutton: 0, rfid: 0 })).toBeUndefined();
  });
});
