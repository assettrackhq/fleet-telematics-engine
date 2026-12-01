import type { TelemetryProvider } from './types.js';

const providers = new Map<string, TelemetryProvider>();

/**
 * Register a telemetry provider. Overwrites if id already registered.
 */
export function registerProvider(provider: TelemetryProvider): void {
  providers.set(provider.id, provider);
}

/**
 * Get a provider by its unique id (used in webhook URL param).
 */
export function getProvider(id: string): TelemetryProvider | undefined {
  return providers.get(id);
}
