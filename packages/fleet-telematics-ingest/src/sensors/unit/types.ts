import type { SensorType } from '../../sensorTypes.js';
import type { SensorConfig } from '../../types.js';
import type { SensorDefinitions } from '../definitions.js';

/** The columns of a `Sensor` row the resolver reads. A Prisma row satisfies it. */
export interface SensorRow {
  id: string;
  type: string;
  name: string;
  index: number;
  parameter: string;
  unit: string | null;
  calculationTable: unknown;
  lowerBound: number | null;
  upperBound: number | null;
  minValue: number | null;
  maxValue: number | null;
  validatorId: string | null;
  config: unknown;
}

/** A sensor about to be written: a row without its id, validator named rather than pointed at. */
export interface SensorDraft {
  type: SensorType;
  name: string;
  index: number;
  parameter: string;
  unit: string | null;
  calculationTable: { x: number; y: number }[];
  config: Record<string, unknown>;
  validator?: string | null;
}

/**
 * A check a channel's value has to pass after the normalizer produced it:
 * the raw reading inside its bounds, the value inside its range, the
 * validator on. Only sensors that set one of these produce a rule, so a unit
 * whose sensors came from its shared mapping has none and its messages are not
 * touched.
 */
export interface ChannelRule {
  /** The normalized-message field: `speed`, `fuelLevel`, `ignition`… */
  field: ChannelField;
  sources: string[];
  lowerBound?: number;
  upperBound?: number;
  minValue?: number;
  maxValue?: number;
  /** The name a sensor reader answers the validator by. */
  validator?: string;
}

export type ChannelField =
  | 'speed'
  | 'mileage'
  | 'fuelLevel'
  | 'externalVoltage'
  | 'batteryVoltage'
  | 'ignition'
  | 'driverKey';

/** What a unit's sensors come down to for ingest and every reader after it. */
export interface CompiledSensors {
  /** The seven channels, in the shape the normalizer has always read. */
  config: SensorConfig;
  /** Every other sensor, by the name expressions read it with. */
  definitions: SensorDefinitions;
  rules: ChannelRule[];
}
