import type { NormalizedMessage } from '../../../ingest/index.js';
import type { CalculatorResult, Event } from '../../types/index.js';
import { BaseCalculator } from '../BaseCalculator.js';
import type { DriverCalcState } from './types.js';

/**
 * DriverCalculator
 *
 * Tracks the active driver per vehicle from telemetry-extracted driver keys
 * (iButton / RFID / driver key). Driver-key resolution to a driver id happens
 * asynchronously before the batch (see processEvents); this calculator only
 * consumes the pre-resolved `message.resolvedDriverId` so it stays synchronous
 * and adds no per-message Redis round-trips.
 *
 * Events generated:
 * - DRIVER_CHANGED: when the active driver for the vehicle changes. Carries
 *   { fromDriverId, toDriverId, driverKey }.
 *
 * Behaviour:
 * - No driver key in the message  -> keep the prior active driver, no event.
 * - Key resolves to the same driver -> no event.
 * - Key resolves to a new driver   -> emit DRIVER_CHANGED, update active driver.
 * - Key present but unresolved     -> treated as "no key" (keep prior driver).
 */
export class DriverCalculator extends BaseCalculator {
  readonly name = 'driver';

  getInitialState(): DriverCalcState {
    return { activeDriverId: null };
  }

  rehydrateState(state: Record<string, unknown>): DriverCalcState {
    const s = state as DriverCalcState;
    return {
      activeDriverId: s.activeDriverId ?? null,
      activeDriverKey: s.activeDriverKey,
      since: s.since,
      lastTimestamp: s.lastTimestamp,
    };
  }

  process(
    message: NormalizedMessage,
    vehicleId: string,
    state: Record<string, unknown>
  ): CalculatorResult {
    const driverState = state as DriverCalcState;
    const events: Event[] = [];

    const currentTimestamp = message.timestamp;

    // Ignore out-of-order messages (consistent with other calculators).
    if (
      driverState.lastTimestamp &&
      currentTimestamp.getTime() < new Date(driverState.lastTimestamp).getTime()
    ) {
      return { newState: driverState, events };
    }

    driverState.lastTimestamp = currentTimestamp.toISOString();

    const driverKey = message.driverKey;
    const resolvedDriverId = message.resolvedDriverId ?? null;

    // No key present, or key did not resolve to a known driver: keep the prior
    // active driver (fallback) and emit nothing.
    if (!driverKey || !resolvedDriverId) {
      return { newState: driverState, events };
    }

    // Active driver unchanged: nothing to do.
    if (driverState.activeDriverId === resolvedDriverId) {
      // Keep the key fresh in case it was previously unknown.
      driverState.activeDriverKey = driverKey;
      return { newState: driverState, events };
    }

    const fromDriverId = driverState.activeDriverId;

    events.push(
      this.createEvent(
        vehicleId,
        'DRIVER_CHANGED',
        currentTimestamp,
        {
          fromDriverId,
          toDriverId: resolvedDriverId,
          driverKey,
        },
        {
          lat: message.lat ?? undefined,
          lon: message.lon ?? undefined,
        }
      )
    );

    driverState.activeDriverId = resolvedDriverId;
    driverState.activeDriverKey = driverKey;
    driverState.since = currentTimestamp.toISOString();

    return { newState: driverState, events };
  }
}

export const driverCalculator = new DriverCalculator();
