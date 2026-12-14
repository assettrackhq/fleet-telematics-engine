import { describe, expect, it } from 'vitest';
import type { NormalizedMessage } from '../../types.js';
import { calibrate, type SensorDefinitions, sensorDefinitionsSchema } from '../definitions.js';
import { sensorReader } from '../index.js';

/**
 * A mapping is written by hand against a device's documentation, and every one
 * of these failures produces a plausible number rather than an error — which is
 * the reason they are worth a test each.
 */

function message(raw: Record<string, unknown>): NormalizedMessage {
  return {
    ident: 'dev-1',
    timestamp: new Date('2026-08-27T10:00:00Z'),
    lat: 59.33,
    lon: 18.06,
    altitude: 0,
    speed: 42,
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
    rawData: raw,
  };
}

const define = (definitions: unknown): SensorDefinitions =>
  sensorDefinitionsSchema.parse(definitions);

describe('measurement', () => {
  it('scales and offsets before calibrating, so a curve is written in real units', () => {
    const read = sensorReader(
      message({ io_270: 500 }),
      define({
        coolant: { type: 'measurement', sources: ['io_270'], scale: 0.1, offset: -40 },
      })
    );

    expect(read.read('coolant')).toBe(10);
  });

  it('interpolates between calibration points and clamps outside the curve', () => {
    const definitions = define({
      tank: {
        type: 'measurement',
        sources: ['fuel_v'],
        calibration: [
          { raw: 1000, value: 0 },
          { raw: 2000, value: 80 },
        ],
      },
    });
    const tank = (fuelV: number) =>
      sensorReader(message({ fuel_v: fuelV }), definitions).read('tank');

    expect(tank(1500)).toBe(40);
    // Clamped, not extrapolated into a negative tank.
    expect(tank(200)).toBe(0);
    expect(tank(9000)).toBe(80);
  });

  it('extends a curve past its ends when the definition says so', () => {
    const definitions = define({
      tank: {
        type: 'measurement',
        sources: ['fuel_v'],
        extend: true,
        calibration: [
          { raw: 1000, value: 0 },
          { raw: 2000, value: 80 },
        ],
      },
    });
    expect(sensorReader(message({ fuel_v: 2500 }), definitions).read('tank')).toBe(120);
  });
});

describe('digital', () => {
  it('reads one bit out of a mask rather than asking whether the mask is non-zero', () => {
    // 32980 is 0b1000000011010100: bit 2 is set, bit 3 is not. Without the bit
    // this reads "greater than zero" and the door is permanently open.
    const definitions = define({
      doorFront: { type: 'digital', sources: ['din'], bit: 2 },
      doorRear: { type: 'digital', sources: ['din'], bit: 3 },
    });

    const read = sensorReader(message({ din: 32980 }), definitions);

    expect(read.read('doorFront')).toBe(true);
    expect(read.read('doorRear')).toBe(false);
  });

  it('inverts when the device reports the opposite of what the name says', () => {
    const read = sensorReader(
      message({ din1: 0 }),
      define({ engineOn: { type: 'digital', sources: ['din1'], invert: true } })
    );

    expect(read.read('engineOn')).toBe(true);
  });
});

describe('state', () => {
  it('names a code, and reads null for one nobody mapped', () => {
    const definitions = define({
      pto: { type: 'state', sources: ['io_239'], states: { '0': 'off', '2': 'working' } },
    });

    expect(sensorReader(message({ io_239: 2 }), definitions).read('pto')).toBe('working');
    // Not the number 7: a calculator comparing `$pto == 'working'` should not
    // silently match nothing while looking like it could.
    expect(sensorReader(message({ io_239: 7 }), definitions).read('pto')).toBeNull();
  });
});

describe('fallback chains', () => {
  it('moves to the next source when a message omits the first', () => {
    const definitions = define({
      ign: { type: 'digital', sources: ['engine.ignition.status', 'din'], bit: 0 },
    });

    // A firmware change: the first path stops arriving.
    expect(sensorReader(message({ din: 1 }), definitions).read('ign')).toBe(true);
  });

  it('stops at a source the device sent as null rather than falling through it', () => {
    // Present and reading nothing is an answer. Falling through would report
    // the standby sensor as if it were the real one.
    const read = sensorReader(
      message({ primary: null, secondary: 42 }),
      define({ temp: { type: 'measurement', sources: ['primary', 'secondary'] } })
    );

    expect(read.read('temp')).toBeNull();
  });
});

describe('virtual', () => {
  it('computes over other definitions', () => {
    const read = sensorReader(
      message({ fuel_v: 2000, io_239: 2 }),
      define({
        tank: {
          type: 'measurement',
          sources: ['fuel_v'],
          calibration: [
            { raw: 1000, value: 0 },
            { raw: 2000, value: 80 },
          ],
        },
        lowFuel: { type: 'virtual', expr: '$tank < 20' },
      })
    );

    expect(read.read('lowFuel')).toBe(false);
  });

  it('reads null for a ring of references instead of exhausting the stack', () => {
    const read = sensorReader(
      message({}),
      define({
        a: { type: 'virtual', expr: '$b + 1' },
        b: { type: 'virtual', expr: '$a + 1' },
      })
    );

    expect(read.read('a')).toBeNull();
  });
});

describe('precedence', () => {
  it('lets a definition override a typed channel, because writing one is deliberate', () => {
    const read = sensorReader(
      message({ can_speed: 88 }),
      define({ speed: { type: 'measurement', sources: ['can_speed'] } })
    );

    // The normalised channel says 42.
    expect(read.read('speed')).toBe(88);
  });

  it('falls through to the open set for a name nobody defined', () => {
    const read = sensorReader(message({ io_500: 7 }), define({}));

    expect(read.read('io_500')).toBe(7);
  });
});

describe('calibrate', () => {
  const pts = [
    { raw: 0, value: 0 },
    { raw: 10, value: 100 },
    { raw: 20, value: 150 },
  ];

  it('extends the end segments when asked, and clamps otherwise', () => {
    expect(calibrate(25, pts)).toBe(150);
    expect(calibrate(25, pts, { extend: true })).toBe(175);
    expect(calibrate(-5, pts, { extend: true })).toBe(-50);
    expect(calibrate(15, pts, { extend: true })).toBe(125);
  });

  it('gives the end value for a zero-span end segment or a single point', () => {
    const flat = [
      { raw: 5, value: 7 },
      { raw: 5, value: 9 },
    ];
    expect(calibrate(1, flat, { extend: true })).toBe(7);
    expect(calibrate(9, [{ raw: 5, value: 7 }], { extend: true })).toBe(7);
  });
});
