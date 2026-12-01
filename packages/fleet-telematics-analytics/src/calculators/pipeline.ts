import type { AlertsProfile, ScoringProfile } from '../analysis-config/defaults.js';
import type { TripProfile } from '../analysis-config/tripProfile.js';
import type { GeofenceData } from '../geofences.js';
import type { Event } from '../types/index.js';
import { ConfigLoader, type EventConfigMap, withConfig } from './ConfigLoader.js';
import { FUEL_CONFIG_KEY } from './FuelCalculator.js';
import type { EventConfigSource } from './eventConfig.js';
import type { MessageContext, StateUpdate } from './pipelineTypes.js';
import { calculators, WATERMARK_STATE } from './registry.js';
import { toStateUpdates } from './stateUpdates.js';
import { TRIP_PRIVATE_KEY } from './TripCalculator.js';

export type { MessageContext, TripSignals } from './pipelineTypes.js';

/** Running a batch of messages through the calculators. */

/**
 * Process a batch of messages with pre-fetched states
 * Optimized for high throughput with batch Redis operations
 *
 * @param contexts - Messages with vehicle IDs and device keys
 * @param prefetchedStates - Pre-fetched states from getStatesBatch
 * @param prefetchedConfigs - Optional pre-fetched configs by vehicleId
 * @param eventConfigService - Optional service for loading dynamic configs
 * @param prefetchedGeofences - Optional pre-fetched geofences by vehicleId
 * @returns Object with events and state updates to batch write
 */
export function processMessagesBatch(
  contexts: MessageContext[],
  prefetchedStates: Map<string, Map<string, Record<string, unknown>>>,
  prefetchedConfigs?: Map<string, EventConfigMap>,
  eventConfigService?: EventConfigSource,
  prefetchedGeofences?: Map<string, GeofenceData[]>,
  /**
   * Resolved trip profiles, prefetched like the geofences above. Absent means
   * nothing is configured and TripCalculator uses the shipped defaults, which
   * is what every fleet got before the profiles existed.
   */
  prefetchedTripProfiles?: Map<string, TripProfile>,
  /** How this fleet judges a driver; see prefetchedTripProfiles above. */
  prefetchedScoringProfiles?: Map<string, ScoringProfile>
): { events: Event[]; stateUpdates: StateUpdate[] } {
  const allEvents: Event[] = [];

  // Create config loader if service is available
  const configLoader = eventConfigService ? new ConfigLoader(eventConfigService) : null;

  // Track in-memory state changes per device (for sequential messages from same device)
  const currentStates = new Map<string, Map<string, Record<string, unknown>>>();

  for (const context of contexts) {
    const { message, vehicleId, deviceKey, speedLimit, fuelProfile } = context;
    // Get or initialize device states
    if (!currentStates.has(deviceKey)) {
      const prefetched = prefetchedStates.get(deviceKey);
      currentStates.set(deviceKey, new Map(prefetched || []));
    }
    const deviceStates = currentStates.get(deviceKey)!;

    // Refuse to run the state machines backwards. See WATERMARK_STATE.
    const messageMs = message.timestamp.getTime();
    const watermark = deviceStates.get(WATERMARK_STATE)?.lastProcessedMs;
    if (typeof watermark === 'number' && messageMs <= watermark) {
      continue;
    }
    deviceStates.set(WATERMARK_STATE, { lastProcessedMs: messageMs });

    // Get config map for this vehicle if available
    const configMap = prefetchedConfigs?.get(vehicleId) ?? null;
    const geofences = prefetchedGeofences?.get(vehicleId);

    // Events emitted by earlier calculators for THIS message, passed forward so
    // later calculators (EcoDrivingCalculator) can reuse/decorate them.
    const messageEvents: Event[] = [];

    for (const calculator of calculators) {
      // Get current state (from in-memory or initialize)
      let state = deviceStates.get(calculator.name);
      if (!state) {
        state = calculator.getInitialState();
      } else {
        state = calculator.rehydrateState(state);
      }

      // Inject configs into state if available
      if (configLoader && configMap) {
        state = configLoader.injectConfigsIntoState(vehicleId, state, calculator.name, configMap);
      }

      let input = message;
      if (calculator.name === 'trip') {
        const profile = context.tripProfile ?? prefetchedTripProfiles?.get(vehicleId);
        state = withConfig(state, 'configThresholds', profile);
        const signals = context.tripSignals;
        if (signals?.ignition !== undefined) input = { ...message, ignition: signals.ignition };
        if (typeof signals?.privateUse === 'boolean') {
          state = { ...state, [TRIP_PRIVATE_KEY]: signals.privateUse };
        }
      }

      // Read for this call only; the calculator strips it from what it returns.
      if (calculator.name === 'fuel' && fuelProfile) {
        state = { ...state, [FUEL_CONFIG_KEY]: fuelProfile };
      }

      if (calculator.name === 'eco') {
        state = withConfig(state, 'configScoring', prefetchedScoringProfiles?.get(vehicleId));
        // Per-vehicle speed limit, so eco speeding agrees with SPEEDING events.
        const limit = typeof speedLimit === 'number' ? speedLimit : undefined;
        state = withConfig(state, 'configSpeedLimit', limit);
      }

      if (calculator.name === 'geofence' && prefetchedGeofences) {
        state = {
          ...state,
          geofences: geofences ?? [],
        };
      }

      // Process message — earlier calculators' events are visible here.
      const result = calculator.process(input, vehicleId, state, messageEvents);

      // Update in-memory state for subsequent messages from same device
      deviceStates.set(calculator.name, result.newState);

      // Collect events (shared list lets later calculators see/decorate them)
      messageEvents.push(...result.events);
    }

    allEvents.push(...messageEvents);
  }

  return { events: allEvents, stateUpdates: toStateUpdates(currentStates) };
}

/**
 * Pre-fetch configs for a batch of vehicle IDs
 * Use this before calling processMessagesBatch for optimal performance
 */
export async function prefetchConfigsForVehicles(
  vehicleIds: string[],
  eventConfigService: EventConfigSource,
  /** Fleet-level alert overrides, merged between the event type and the vehicle. */
  alertLayers?: Map<string, AlertsProfile>
): Promise<Map<string, EventConfigMap>> {
  const configLoader = new ConfigLoader(eventConfigService);
  return configLoader.loadConfigsForVehicles(vehicleIds, alertLayers);
}
