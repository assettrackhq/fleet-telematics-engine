import { getTrackerPreset, mergeSensorConfig } from '../constants/trackerPresets.js';
import type { FlespiMessage, NormalizedMessage, SensorConfig } from '../types.js';
import { buildNormalizedMessage } from './formatters.js';
import { applyVehicleOverrides } from './transformers.js';
import type { VehicleOverrides } from './types.js';

/**
 * NormalizerService
 *
 * Normalizes raw flespi messages to a consistent format with standard units:
 * - Speed: km/h
 * - Mileage: km
 * - Fuel: liters
 * - Voltage: V
 * - Temperature: Celsius
 */
export class NormalizerService {
  private deviceConfigs: Map<string, SensorConfig> = new Map();
  private identConfigs: Map<string, SensorConfig> = new Map();

  setDeviceConfig(deviceId: string, config: SensorConfig, overrides?: VehicleOverrides): void {
    const preset = getTrackerPreset(config.trackerType);
    const merged = mergeSensorConfig(preset, config);
    const resolved = applyVehicleOverrides(merged, overrides);
    this.deviceConfigs.set(deviceId, resolved);
  }

  setIdentConfig(ident: string, config: SensorConfig, overrides?: VehicleOverrides): void {
    const preset = getTrackerPreset(config.trackerType);
    const merged = mergeSensorConfig(preset, config);
    const resolved = applyVehicleOverrides(merged, overrides);
    this.identConfigs.set(ident, resolved);
  }

  getDeviceConfig(deviceId: string): SensorConfig {
    return this.deviceConfigs.get(deviceId) || getTrackerPreset();
  }

  getIdentConfig(ident: string): SensorConfig {
    return this.identConfigs.get(ident) || getTrackerPreset();
  }

  normalize(raw: FlespiMessage): NormalizedMessage | null {
    const rawDeviceId = raw['device.id'];
    const deviceId = rawDeviceId != null ? String(rawDeviceId) : undefined;
    if (!deviceId) {
      return null;
    }

    const config = this.getDeviceConfig(deviceId);
    return buildNormalizedMessage(raw, config, deviceId, undefined);
  }

  normalizeWithIdent(raw: FlespiMessage): NormalizedMessage | null {
    const rawDeviceId = raw['device.id'];
    const deviceId = rawDeviceId != null ? String(rawDeviceId) : undefined;
    const ident = raw.ident;

    if (!deviceId && !ident) {
      return null;
    }

    const config = deviceId
      ? (this.deviceConfigs.get(deviceId) ?? (ident ? this.identConfigs.get(ident) : undefined))
      : ident
        ? this.identConfigs.get(ident)
        : undefined;
    const resolvedConfig = config ?? getTrackerPreset();
    return buildNormalizedMessage(raw, resolvedConfig, deviceId, ident);
  }
}

export const normalizerService = new NormalizerService();
