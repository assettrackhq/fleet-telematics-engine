import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { FuelProfile } from '../analysis-config/fuelProfile.js';
import type { TripProfile } from '../analysis-config/tripProfile.js';

/**
 * Message with context for batch processing
 */
export interface MessageContext {
  message: NormalizedMessage;
  vehicleId: string;
  organizationId: string;
  deviceKey: string; // deviceId or ident (prefixed) to avoid collisions
  /**
   * Per-vehicle speed limit (km/h) from Vehicle.speedLimit, injected into the
   * EcoDrivingCalculator state so eco speeding agrees with SPEEDING events.
   */
  speedLimit?: number | null;
  /** The unit's fuel module (#114) from the cached device index; absent means defaults. */
  fuelProfile?: FuelProfile;
  /** The unit's trip detection (#115) from the cached device index; absent means defaults. */
  tripProfile?: TripProfile;
  /**
   * The unit's own trip sensors read off this message (#115): its chosen
   * ignition, which trip detection reads instead of the channel, and its
   * private-use switch. Absent when the unit chose none.
   */
  tripSignals?: TripSignals;
}

export interface TripSignals {
  ignition?: boolean | null;
  privateUse?: boolean | null;
}

/**
 * State update for batch write
 */
export interface StateUpdate {
  calculatorName: string;
  deviceKey: string;
  state: Record<string, unknown>;
  ttlSeconds?: number;
}
