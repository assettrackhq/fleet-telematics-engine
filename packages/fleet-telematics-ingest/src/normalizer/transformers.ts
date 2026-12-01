import { VALIDATION_LIMITS } from '../constants/trackerPresets.js';
import type { FlespiMessage, SensorConfig } from '../types.js';
import { getFirstValue, getNestedValue } from './parsers.js';
import type { VehicleOverrides } from './types.js';

export { coerceDriverKey, normalizeDriverKey, normalizeIgnition } from './driverIgnition.js';

export function applyVehicleOverrides(
  config: SensorConfig,
  overrides?: VehicleOverrides
): SensorConfig {
  if (!overrides) {
    return config;
  }

  const next: SensorConfig = {
    ...config,
    mileage: config.mileage ? { ...config.mileage } : undefined,
    fuel: config.fuel ? { ...config.fuel } : undefined,
  };

  const mileageOffset = overrides.initialMileage;
  if (next.mileage && mileageOffset !== null && mileageOffset !== undefined) {
    if (next.mileage.offset === undefined) {
      next.mileage.offset = mileageOffset;
    }
  }

  const tankVolume = overrides.fuelTankVolume;
  if (next.fuel && next.fuel.type === 'percent' && tankVolume && tankVolume > 0) {
    if (!next.fuel.tankVolume || next.fuel.tankVolume <= 0) {
      next.fuel.tankVolume = tankVolume;
    }
  }

  return next;
}

export function normalizeSpeed(raw: FlespiMessage, config: SensorConfig): number | null {
  const speedConfig = config.speed;
  if (!speedConfig) return null;

  const value = getNestedValue(raw, speedConfig.source);
  if (value === null || value === undefined || typeof value !== 'number') {
    return null;
  }

  let speedKmh: number;
  switch (speedConfig.unit) {
    case 'ms':
      speedKmh = value * 3.6;
      break;
    default:
      speedKmh = value;
  }

  if (speedKmh < 0 || speedKmh > VALIDATION_LIMITS.MAX_SPEED_KMH) {
    return null;
  }

  return Math.round(speedKmh * 10) / 10;
}

export function normalizeMileage(raw: FlespiMessage, config: SensorConfig): number | null {
  const mileageConfig = config.mileage;
  if (!mileageConfig) return null;

  const value = getFirstValue(raw, [mileageConfig.source, ...(mileageConfig.fallbacks ?? [])]);
  if (value === null || value === undefined || typeof value !== 'number') {
    return null;
  }

  let mileageKm: number;
  switch (mileageConfig.unit) {
    case 'm':
      mileageKm = value / 1000;
      break;
    default:
      mileageKm = value;
  }

  if (mileageConfig.offset !== undefined && mileageConfig.offset !== null) {
    mileageKm += mileageConfig.offset;
  }

  if (mileageKm < 0 || mileageKm > VALIDATION_LIMITS.MAX_MILEAGE_KM) {
    return null;
  }

  return Math.round(mileageKm * 100) / 100;
}

export function normalizeVoltage(
  raw: FlespiMessage,
  config: SensorConfig,
  type: 'battery' | 'external'
): number | null {
  const voltageConfig = type === 'battery' ? config.batteryVoltage : config.externalVoltage;
  if (!voltageConfig) return null;

  const value = getNestedValue(raw, voltageConfig.source);
  if (value === null || value === undefined || typeof value !== 'number') {
    return null;
  }

  let voltageV: number;
  switch (voltageConfig.unit) {
    case 'mv':
      voltageV = value / 1000;
      break;
    default:
      voltageV = value;
  }

  if (voltageV < 0 || voltageV > 100) {
    return null;
  }

  return Math.round(voltageV * 100) / 100;
}
