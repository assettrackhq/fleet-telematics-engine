import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { EcoState } from '../types/index.js';

/** Open a fresh accumulation window (TRIP_START). */
export function freshTripState(inTrip: boolean): EcoState {
  return {
    inTrip,
    tripStart: undefined,
    lastTimestamp: undefined,
    lastFuelLevel: undefined,
    startFuelSamples: [],
    recentFuelSamples: [],
    refuelLiters: 0,
    fuelSampleCount: 0,
    messageCount: 0,
    hasFuel: false,
    idleSec: 0,
    engineOnSec: 0,
    harshAccelCount: 0,
    harshBrakeCount: 0,
    harshCornerCount: 0,
    speedingExcessKmhSec: 0,
    hasRpm: false,
    rpmSum: 0,
    rpmCount: 0,
    rpmPeak: 0,
    rpmOverRevCount: 0,
  };
}

export function resetTripState(eco: EcoState, message: NormalizedMessage, inTrip = true): void {
  const fresh = freshTripState(inTrip);
  fresh.tripStart = inTrip ? message.timestamp : undefined;
  fresh.lastTimestamp = message.timestamp;
  // Seed the fuel baseline so the first consumption delta is correct.
  fresh.lastFuelLevel = typeof message.fuelLevel === 'number' ? message.fuelLevel : undefined;
  fresh.hasFuel = typeof message.fuelLevel === 'number';
  // Preserve injected config (not trip accumulation) across resets.
  fresh.configSpeedLimit = eco.configSpeedLimit;
  Object.assign(eco, fresh);
}
