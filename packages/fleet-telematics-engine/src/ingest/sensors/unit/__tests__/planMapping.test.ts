import { describe, expect, it } from 'vitest';
import { sensorDefinitionsSchema } from '../../definitions.js';
import { planMappingSensors } from '../resolve.js';

const CONFIG = { trackerType: 'custom', fuel: { source: 'fuel.volume', type: 'liters' } };

const names = (drafts: ReturnType<typeof planMappingSensors>) => drafts?.map((d) => d.name) ?? null;

describe('planMappingSensors', () => {
  it('plans a stored mapping read back through the schema, defaults filled in', () => {
    const stored = sensorDefinitionsSchema.parse({
      tank_b: { type: 'measurement', sources: ['lls.2'], unit: 'L' },
    });
    expect(stored.tank_b).toMatchObject({ extend: false });

    expect(names(planMappingSensors(CONFIG, stored))).toContain('tank_b');
  });

  it('refuses a mapping whose curve extends, which a sensor list cannot say', () => {
    const stored = sensorDefinitionsSchema.parse({
      tank_b: {
        type: 'measurement',
        sources: ['lls.2'],
        extend: true,
        calibration: [
          { raw: 0, value: 0 },
          { raw: 100, value: 50 },
        ],
      },
    });

    expect(planMappingSensors(CONFIG, stored)).toBeNull();
  });
});
