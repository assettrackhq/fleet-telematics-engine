import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { EcoState, Event, TripEcoMetrics } from '../types/index.js';

/** Middle value of a small sample, or null when there is nothing to take. */
function median(values: number[] | undefined): number | null {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export interface FuelCoverageOptions {
  /** Share of messages that must carry fuel before a trip is scored on fuel. */
  minFuelCoverage: number;
  /** Endpoint window width for the start/end medians. */
  fuelEndpointSamples: number;
}

/**
 * Litres burnt over the trip: what the tank lost, plus whatever was added.
 *
 * Returns null when the arithmetic cannot be trusted — the level ended higher
 * than it started with no refill big enough to explain it, which says the
 * sensor drifted rather than the vehicle gained fuel. A null scores neutral,
 * so a faulty sensor costs the driver nothing either way.
 */
function tripFuelConsumed(
  eco: EcoState,
  minFuelCoverage: number,
  fuelEndpointSamples: number
): number | null {
  const messages = eco.messageCount ?? 0;
  const samples = eco.fuelSampleCount ?? 0;
  if (messages === 0 || samples / messages < minFuelCoverage) return null;

  // Widen the endpoints only as far as the data allows: on a trip with four
  // readings, taking three at each end would measure the same fuel twice and
  // report that nothing was burnt.
  const width = Math.min(fuelEndpointSamples, Math.floor(samples / 2));
  if (width < 1) return null;

  const start = median(eco.startFuelSamples?.slice(0, width));
  const end = median(eco.recentFuelSamples?.slice(-width));
  if (start === null || end === null) return null;

  const consumed = start - end + (eco.refuelLiters ?? 0);
  if (!Number.isFinite(consumed) || consumed < 0) return null;
  return round2(consumed);
}

export function buildTripMetrics(
  eco: EcoState,
  tripEndEvent: Event,
  message: NormalizedMessage,
  fuel: FuelCoverageOptions
): TripEcoMetrics {
  const data = (tripEndEvent.data ?? {}) as Record<string, unknown>;
  const distanceKm = typeof data.distance === 'number' ? data.distance : 0;
  const durationSec = typeof data.duration === 'number' ? data.duration : 0;

  // Capture harsh events that arrive together with TRIP_END (last message).
  // accumulate() only runs while inTrip; on the closing message inTrip is still
  // true so they were already counted there. Nothing extra to do here.
  void message;

  const fuelConsumedLiters = eco.hasFuel
    ? tripFuelConsumed(eco, fuel.minFuelCoverage, fuel.fuelEndpointSamples)
    : null;
  const messages = eco.messageCount ?? 0;
  const fuelCoverage = messages > 0 ? round4((eco.fuelSampleCount ?? 0) / messages) : null;
  const rpmAvg = eco.hasRpm && eco.rpmCount > 0 ? round2(eco.rpmSum / eco.rpmCount) : null;
  const rpmPeak = eco.hasRpm ? eco.rpmPeak : null;
  const rpmOverRevRatio =
    eco.hasRpm && eco.rpmCount > 0 ? round4(eco.rpmOverRevCount / eco.rpmCount) : null;

  return {
    distanceKm,
    durationSec,
    idleSec: Math.round(eco.idleSec),
    engineOnSec: typeof eco.engineOnSec === 'number' ? Math.round(eco.engineOnSec) : null,
    harshAccelCount: eco.harshAccelCount,
    harshBrakeCount: eco.harshBrakeCount,
    harshCornerCount: eco.harshCornerCount,
    speedingExcessKmhSec: round2(eco.speedingExcessKmhSec),
    fuelConsumedLiters,
    fuelCoverage,
    rpmAvg,
    rpmPeak,
    rpmOverRevRatio,
    hasRpm: eco.hasRpm,
  };
}
