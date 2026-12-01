import { storedUnit } from './types.js';
export default storedUnit({
  name: 'demo trailer (Flespi generic)',
  trackerType: 'flespi_generic',
  sensors: [
    {
      id: 'draft_0',
      type: 'speed',
      name: 'speed',
      index: 1,
      parameter: 'position.speed',
      unit: 'km/h',
      calculationTable: [],
      config: { unit: 'km/h' },
    },
    {
      id: 'draft_1',
      type: 'mileage',
      name: 'mileage',
      index: 1,
      parameter: 'ti_vehicle_mileage',
      unit: 'km',
      calculationTable: [],
      config: { unit: 'km' },
    },
    {
      id: 'draft_2',
      type: 'battery_level',
      name: 'batteryVoltage',
      index: 1,
      parameter: 'ti_vehicle_battery',
      unit: 'V',
      calculationTable: [],
      config: { unit: 'V' },
    },
  ],
});
