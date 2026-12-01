import type { SensorConfig } from '../types.js';
import { TRACKER_PRESETS } from './trackerPresetData.js';

export { TRACKER_PRESETS };

/**
 * Default configuration for unknown tracker types.
 * Uses most common flespi message format.
 * Note: trip.mileage is per-trip mileage, not cumulative odometer
 */
export const DEFAULT_SENSOR_CONFIG: SensorConfig = {
  trackerType: 'custom',
  speed: {
    source: 'position.speed',
    unit: 'kmh',
  },
  mileage: {
    // Wialon retranslator sends trip.mileage in METRES. Reading it as
    // kilometres put a real reading of 39,889,157 far past
    // MAX_MILEAGE_KM, so the transform returned null and every point stored a
    // mileage of 0 — no odometer, no distance in reports. As metres the same
    // reading is 39,889 km, which is an ordinary truck odometer.
    source: 'trip.mileage',
    // Deliberately no fallback to `custom.odo`, which these devices also send.
    // It is the distance since the last message, not an odometer, and this
    // column is an odometer: adding it put 40,029 km and 0.12 km side by side
    // in the same field, one of them an absolute reading and the other a step.
    // Anything reading the column as a total then reports a vehicle that has
    // travelled 120 metres in its life.
    //
    // Nothing is lost by leaving it out. Where the device sends no odometer the
    // accumulator integrates GPS, which measured 62,834 m against the device's
    // own 62,575 m over six hours — half a percent apart.
    unit: 'm',
  },
  fuel: {
    source: 'fuel.volume', // Wialon retranslator sends fuel.volume
    /**
     * The LLS probes these devices carry. When `fuel.volume` stops arriving
     * nothing fails — the level simply reads null, which is indistinguishable
     * from a vehicle that has no fuel sensor.
     *
     * Raw counts, not litres: turning them into litres needs the tank's
     * calibration table, which only the operator has. Configured here so the
     * source is found the moment that table is entered.
     */
    fallbacks: ['custom.lls_lvl_add1', 'custom.lls_lvl_add2'],
    type: 'liters',
    // 32768 is a saturated 15-bit reading: a disconnected or out-of-range
    // probe. Calibration clamps to its top point, so without this the tank
    // reads full exactly when the sensor has failed.
    invalidAtOrAbove: 32768,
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
    // Measured over 333 messages from these devices: bit 0 of `din` was set on 100%
    // of readings above 5 km/h and 69% of stationary ones — on whenever the
    // vehicle moves, off on the third of stops where the key is out. The other
    // always-high bits (4, 7, 15) stay set on 96% of stops; they are power
    // rails, not the ignition.
    fallback: { source: 'din', bit: 0 },
  },
};

/**
 * Get sensor configuration for a tracker type.
 * Falls back to default if tracker type is unknown.
 */
export function getTrackerPreset(trackerType?: string): SensorConfig {
  if (!trackerType) {
    return DEFAULT_SENSOR_CONFIG;
  }
  return TRACKER_PRESETS[trackerType.toLowerCase()] || DEFAULT_SENSOR_CONFIG;
}

/**
 * Merge custom config with preset defaults.
 * Custom config values override preset values.
 */
export function mergeSensorConfig(
  preset: SensorConfig,
  custom: Partial<SensorConfig>
): SensorConfig {
  return {
    ...preset,
    ...custom,
    speed: custom.speed || preset.speed,
    mileage: custom.mileage || preset.mileage,
    fuel: custom.fuel || preset.fuel,
    externalVoltage: custom.externalVoltage || preset.externalVoltage,
    batteryVoltage: custom.batteryVoltage || preset.batteryVoltage,
    ignition: custom.ignition || preset.ignition,
  };
}

/**
 * Validation constants
 */
export const VALIDATION_LIMITS = {
  MIN_LATITUDE: -90,
  MAX_LATITUDE: 90,
  MIN_LONGITUDE: -180,
  MAX_LONGITUDE: 180,
  MAX_SPEED_KMH: 300, // Max realistic vehicle speed
  MAX_FUEL_LITERS: 1000, // Max realistic fuel tank
  MAX_MILEAGE_KM: 5_000_000, // Max realistic mileage
  MAX_FUTURE_TIMESTAMP_MS: 60_000, // Max 1 minute in the future
};
