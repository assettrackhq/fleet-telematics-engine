/**
 * The fixed sensor type catalogue (#110).
 *
 * Fixed on purpose: a type is what the rest of the system asks for — trips ask
 * for ignition, fuel reports for fuel level, driver identification for the
 * driver key — so a type somebody invents cannot be asked for by anything.
 * Anything without a type of its own is a Digital input or an Analog value.
 *
 * `channel` names the slot of the normalized message the first sensor of that
 * type fills (speed, ignition, fuel level…). The others are read by name, the
 * way an expression reads `$doorFront`.
 */

export const SENSOR_GROUPS = [
  'engine',
  'movement',
  'fuel',
  'power',
  'security',
  'driver',
  'cargo',
  'generic',
] as const;

export type SensorGroup = (typeof SENSOR_GROUPS)[number];

/** What a reading is: on/off, a number, or text (a driver key). */
export type SensorValueKind = 'boolean' | 'number' | 'string';

/** The normalized-message slot a type fills, named as `SensorConfig` names it. */
export type SensorChannel =
  | 'speed'
  | 'mileage'
  | 'fuel'
  | 'externalVoltage'
  | 'batteryVoltage'
  | 'ignition'
  | 'driverKey';

export interface SensorTypeInfo {
  group: SensorGroup;
  value: SensorValueKind;
  /** The unit a new sensor of this type starts with. */
  unit?: string;
  channel?: SensorChannel;
  /** Whether a unit may carry more than one (fuel tanks, driver slots, inputs). */
  multiple: boolean;
}

export const SENSOR_TYPES = {
  ignition: { group: 'engine', value: 'boolean', channel: 'ignition', multiple: false },
  engine_hours: { group: 'engine', value: 'number', unit: 'h', multiple: false },
  rpm: { group: 'engine', value: 'number', unit: 'rpm', multiple: false },
  engine_temperature: { group: 'engine', value: 'number', unit: '°C', multiple: false },

  mileage: { group: 'movement', value: 'number', unit: 'km', channel: 'mileage', multiple: false },
  speed: { group: 'movement', value: 'number', unit: 'km/h', channel: 'speed', multiple: false },
  acceleration: { group: 'movement', value: 'number', unit: 'g', multiple: false },

  fuel_level: { group: 'fuel', value: 'number', unit: 'L', channel: 'fuel', multiple: true },
  fuel_rate: { group: 'fuel', value: 'number', unit: 'L/h', multiple: false },
  fuel_consumed: { group: 'fuel', value: 'number', unit: 'L', multiple: false },

  external_voltage: {
    group: 'power',
    value: 'number',
    unit: 'V',
    channel: 'externalVoltage',
    multiple: false,
  },
  battery_level: {
    group: 'power',
    value: 'number',
    unit: 'V',
    channel: 'batteryVoltage',
    multiple: false,
  },

  door: { group: 'security', value: 'boolean', multiple: true },
  cargo_door: { group: 'security', value: 'boolean', multiple: true },
  alarm: { group: 'security', value: 'boolean', multiple: false },
  seatbelt: { group: 'security', value: 'boolean', multiple: true },
  private_use: { group: 'security', value: 'boolean', multiple: false },

  driver_id: { group: 'driver', value: 'string', channel: 'driverKey', multiple: true },

  load_weight: { group: 'cargo', value: 'number', unit: 'kg', multiple: false },
  temperature: { group: 'cargo', value: 'number', unit: '°C', multiple: true },
  tyre_pressure: { group: 'cargo', value: 'number', unit: 'bar', multiple: true },

  digital_input: { group: 'generic', value: 'boolean', multiple: true },
  analog: { group: 'generic', value: 'number', multiple: true },
} as const satisfies Record<string, SensorTypeInfo>;

export type SensorType = keyof typeof SENSOR_TYPES;

export const SENSOR_TYPE_KEYS = Object.keys(SENSOR_TYPES) as [SensorType, ...SensorType[]];

export function sensorTypeInfo(type: SensorType): SensorTypeInfo {
  return SENSOR_TYPES[type];
}

/** The sensor type that fills each normalized channel. */
export const CHANNEL_TYPES: Record<SensorChannel, SensorType> = {
  speed: 'speed',
  mileage: 'mileage',
  fuel: 'fuel_level',
  externalVoltage: 'external_voltage',
  batteryVoltage: 'battery_level',
  ignition: 'ignition',
  driverKey: 'driver_id',
};

/**
 * The name a channel sensor goes by in expressions: the normalized field it
 * fills, so `$fuelLevel` reads the same number whether it was configured as a
 * sensor or as the old mapping.
 */
export const CHANNEL_NAMES: Record<SensorChannel, string> = {
  speed: 'speed',
  mileage: 'mileage',
  fuel: 'fuelLevel',
  externalVoltage: 'externalVoltage',
  batteryVoltage: 'batteryVoltage',
  ignition: 'ignition',
  driverKey: 'driverKey',
};
