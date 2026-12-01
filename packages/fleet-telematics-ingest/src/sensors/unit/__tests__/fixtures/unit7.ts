import { storedUnit } from './types.js';
export default storedUnit({
  name: 'prod calibration in the old { x, y } shape',
  sensors: [
    {
      id: 'draft_0',
      type: 'fuel_level',
      name: 'fuelLevel',
      index: 1,
      parameter: 'ain.1',
      unit: 'L',
      calculationTable: [],
      config: {
        type: 'raw',
        calibration: [
          { x: 0, y: 0 },
          { x: 100, y: 50 },
        ],
      },
    },
  ],
});
