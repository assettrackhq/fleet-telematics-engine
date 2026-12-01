import type { AlertsProfile } from '../analysis-config/defaults.js';

/** What the calculators read of an event type's merged configuration. */
export interface EventConfigEntry {
  slug: string;
  effectiveTriggerConfig: Record<string, unknown>;
}

/** Where a host's alert-rule configuration comes from. Routly's `EventConfigService` satisfies it. */
export interface EventConfigSource {
  getAllMergedConfigsForVehicle(vehicleId: string): Promise<EventConfigEntry[]>;
  getAllMergedConfigsForVehicles(
    vehicleIds: string[],
    alertLayers?: Map<string, AlertsProfile>
  ): Promise<Map<string, EventConfigEntry[]>>;
}
