import type { StateUpdate } from './pipelineTypes.js';

// Default TTL for calculator states (7 days) - prevents memory leak from inactive devices
const DEFAULT_STATE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Convert final states to the updates array a batch write takes. */
export function toStateUpdates(
  currentStates: Map<string, Map<string, Record<string, unknown>>>
): StateUpdate[] {
  const stateUpdates: StateUpdate[] = [];
  // Note: Remove geofences from state before persisting to Redis (they're large and already cached)
  for (const [deviceKey, deviceStates] of currentStates) {
    for (const [calculatorName, state] of deviceStates) {
      // Strip geofences array from geofence calculator state - it's injected at runtime
      // This prevents Redis memory bloat from storing large polygon geometries
      if (calculatorName === 'geofence' && 'geofences' in state) {
        const { geofences, ...stateWithoutGeofences } = state as Record<string, unknown>;
        void geofences;
        stateUpdates.push({
          calculatorName,
          deviceKey,
          state: stateWithoutGeofences,
          ttlSeconds: DEFAULT_STATE_TTL_SECONDS,
        });
      } else {
        stateUpdates.push({
          calculatorName,
          deviceKey,
          state,
          ttlSeconds: DEFAULT_STATE_TTL_SECONDS,
        });
      }
    }
  }
  return stateUpdates;
}
