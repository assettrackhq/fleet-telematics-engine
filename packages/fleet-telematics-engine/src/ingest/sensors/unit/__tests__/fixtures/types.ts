import type { SensorRow } from '../../types.js';

interface StoredUnit {
  name: string;
  trackerType?: string;
  sensors: Omit<SensorRow, 'lowerBound' | 'upperBound' | 'minValue' | 'maxValue' | 'validatorId'>[];
}

/** Persisted rows captured before removing the compatibility path. */
export function storedUnit(unit: StoredUnit) {
  return {
    ...unit,
    sensors: unit.sensors.map(
      (row): SensorRow => ({
        lowerBound: null,
        upperBound: null,
        minValue: null,
        maxValue: null,
        validatorId: null,
        ...row,
      })
    ),
  };
}
