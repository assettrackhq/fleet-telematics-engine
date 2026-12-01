import { storedUnit } from './types.js';
export default storedUnit({
  name: 'prod percent fuel with tank volume',
  trackerType: 'teltonika',
  sensors: [
    {
      id: 'draft_0',
      type: 'ignition',
      name: 'ignition',
      index: 1,
      parameter: 'din',
      unit: null,
      calculationTable: [],
      config: { bit: 0, invert: false },
    },
    {
      id: 'draft_1',
      type: 'fuel_level',
      name: 'fuelLevel',
      index: 1,
      parameter: 'can.fuel.level',
      unit: 'L',
      calculationTable: [],
      config: { type: 'percent', tankVolume: 300 },
    },
  ],
});
