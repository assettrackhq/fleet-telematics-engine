import type { SensorConfig } from '../types.js';

/**
 * Default sensor configurations for popular GPS tracker brands.
 * These presets define how to extract and normalize data from each tracker type.
 */

export const TRACKER_PRESETS: Record<string, SensorConfig> = {
  /**
   * Teltonika (FMB/FMC/FMM series)
   * - Speed: km/h from position.speed
   * - Mileage: km from can.vehicle.mileage or vehicle.mileage
   * - Fuel: Various sources depending on model
   * - Voltage: mV from external.powersource.voltage
   */
  teltonika: {
    trackerType: 'teltonika',
    speed: {
      source: 'position.speed',
      unit: 'kmh',
    },
    mileage: {
      source: 'can.vehicle.mileage',
      unit: 'km',
    },
    fuel: {
      source: 'can.fuel.level',
      type: 'percent',
    },
    externalVoltage: {
      source: 'external.powersource.voltage',
      unit: 'mv',
    },
    batteryVoltage: {
      source: 'battery.voltage',
      unit: 'mv',
    },
    ignition: {
      source: 'engine.ignition.status',
      invert: false,
    },
  },

  /**
   * Queclink (GL/GV series)
   * - Speed: m/s from position.speed (needs conversion)
   * - Mileage: meters from vehicle.mileage (needs conversion)
   * - Voltage: V from external.powersource.voltage
   */
  queclink: {
    trackerType: 'queclink',
    speed: {
      source: 'position.speed',
      unit: 'ms', // Queclink sends speed in m/s
    },
    mileage: {
      source: 'vehicle.mileage',
      unit: 'm', // Queclink sends mileage in meters
    },
    fuel: {
      source: 'ain.1', // Analog input for fuel sensor
      type: 'raw',
    },
    externalVoltage: {
      source: 'external.powersource.voltage',
      unit: 'v',
    },
    batteryVoltage: {
      source: 'battery.voltage',
      unit: 'mv',
    },
    ignition: {
      source: 'io.1', // Digital input 1
      invert: false,
    },
  },

  /**
   * Concox (JM/GT/AT series)
   * - Speed: km/h from position.speed
   * - Mileage: km from vehicle.mileage
   * - Voltage: V from external.powersource.voltage
   */
  concox: {
    trackerType: 'concox',
    speed: {
      source: 'position.speed',
      unit: 'kmh',
    },
    mileage: {
      source: 'vehicle.mileage',
      unit: 'km',
    },
    fuel: {
      source: 'fuel.level',
      type: 'percent',
    },
    externalVoltage: {
      source: 'external.powersource.voltage',
      unit: 'v',
    },
    batteryVoltage: {
      source: 'battery.voltage',
      unit: 'v',
    },
    ignition: {
      source: 'engine.ignition.status',
      invert: false,
    },
  },

  /**
   * Ruptela (FM-Eco4/Pro4/HCV5)
   * - Speed: km/h from position.speed
   * - Mileage: km from can.vehicle.mileage
   * - Fuel: liters from can.fuel.level
   * - Voltage: mV
   */
  ruptela: {
    trackerType: 'ruptela',
    speed: {
      source: 'position.speed',
      unit: 'kmh',
    },
    mileage: {
      source: 'can.vehicle.mileage',
      unit: 'km',
    },
    fuel: {
      source: 'can.fuel.level',
      type: 'liters',
    },
    externalVoltage: {
      source: 'external.powersource.voltage',
      unit: 'mv',
    },
    batteryVoltage: {
      source: 'battery.voltage',
      unit: 'mv',
    },
    ignition: {
      source: 'engine.ignition.status',
      invert: false,
    },
  },
};
