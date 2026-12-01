import type { AlertsProfile } from '../analysis-config/defaults.js';
import type { EventConfigEntry, EventConfigSource } from './eventConfig.js';
import { injectHarshConfig, injectIdleConfig, injectSpeedConfig } from './configState.js';

export { withConfig } from './configState.js';

/**
 * ConfigLoader
 *
 * Loads event configurations from an EventConfigSource and injects them into calculator states.
 * Provides dynamic configuration for calculators based on vehicle-specific or global settings.
 */

// ============================================
// Type Definitions
// ============================================

export type EventConfigMap = Map<string, EventConfigEntry>;

// ============================================
// ConfigLoader Class
// ============================================

export class ConfigLoader {
  private eventConfigService: EventConfigSource;

  constructor(eventConfigService: EventConfigSource) {
    this.eventConfigService = eventConfigService;
  }

  /**
   * Load all event configs for a vehicle as a map of slug to config
   */
  async loadConfigsForVehicle(vehicleId: string): Promise<EventConfigMap> {
    const configs = await this.eventConfigService.getAllMergedConfigsForVehicle(vehicleId);
    const configMap: EventConfigMap = new Map();

    for (const config of configs) {
      configMap.set(config.slug, config);
    }

    return configMap;
  }

  /**
   * Batch variant: load configs for many vehicles with a single service call.
   */
  async loadConfigsForVehicles(
    vehicleIds: string[],
    alertLayers?: Map<string, AlertsProfile>
  ): Promise<Map<string, EventConfigMap>> {
    const byVehicle = await this.eventConfigService.getAllMergedConfigsForVehicles(
      vehicleIds,
      alertLayers
    );
    const result = new Map<string, EventConfigMap>();
    for (const [vehicleId, configs] of byVehicle) {
      const configMap: EventConfigMap = new Map();
      for (const config of configs) configMap.set(config.slug, config);
      result.set(vehicleId, configMap);
    }
    return result;
  }

  /**
   * Inject config values into calculator state based on calculator name
   */
  injectConfigsIntoState(
    _vehicleId: string,
    state: Record<string, unknown>,
    calculatorName: string,
    configMap: EventConfigMap
  ): Record<string, unknown> {
    switch (calculatorName) {
      case 'speed':
        return injectSpeedConfig(state, configMap);
      case 'idle':
        return injectIdleConfig(state, configMap);
      case 'harsh':
        return injectHarshConfig(state, configMap);
      default:
        return state;
    }
  }
}

// ============================================
// Factory function
// ============================================

export function createConfigLoader(eventConfigService: EventConfigSource): ConfigLoader {
  return new ConfigLoader(eventConfigService);
}
