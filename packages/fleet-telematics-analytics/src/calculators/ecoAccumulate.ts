import type { NormalizedMessage } from 'fleet-telematics-ingest';
import type { EcoState, Event } from '../types/index.js';
import { extractRpm } from './eco/RpmAnalyzer.js';

/** The thresholds `accumulateEco` judges a message by, owned by the calculator. */
export interface EcoAccumulateConfig {
  idleSpeedThreshold: number;
  defaultSpeedingThreshold: number;
  maxSampleGapSec: number;
  refuelStepLiters: number;
  fuelEndpointSamples: number;
}

/**
 * Accumulate idle, speeding excess, fuel, RPM and harsh counts for one message.
 *
 * Idling and speeding are time-weighted by the gap since the previous in-trip
 * message; fuel is endpoints plus refills (see below); harsh counts are reused
 * from the HarshEventCalculator's output for this message, not re-detected.
 */
export function accumulateEco(
  eco: EcoState,
  message: NormalizedMessage,
  priorEvents: Event[],
  overRevRpm: number,
  config: EcoAccumulateConfig
): void {
  const ts = message.timestamp;
  const speed = typeof message.speed === 'number' ? message.speed : null;
  const ignitionOn = message.ignition === true;

  // Sample duration since the previous in-trip message.
  let sampleSec = 0;
  if (eco.lastTimestamp) {
    const delta = (ts.getTime() - eco.lastTimestamp.getTime()) / 1000;
    if (delta > 0 && delta <= config.maxSampleGapSec) sampleSec = delta;
  }

  // Idling, and the engine-running time it is judged against.
  if (sampleSec > 0 && ignitionOn) {
    eco.engineOnSec = (eco.engineOnSec ?? 0) + sampleSec;
    if (speed !== null && speed < config.idleSpeedThreshold) {
      eco.idleSec += sampleSec;
    }
  }

  // Speeding excess: time-weighted over-limit speed. Use the per-vehicle
  // speedLimit (injected) so this agrees with the SPEEDING events; fall back
  // to the default only when unset.
  const speedingThreshold =
    typeof eco.configSpeedLimit === 'number'
      ? eco.configSpeedLimit
      : config.defaultSpeedingThreshold;
  if (sampleSec > 0 && speed !== null && speed > speedingThreshold) {
    eco.speedingExcessKmhSec += (speed - speedingThreshold) * sampleSec;
  }

  // Fuel burnt is what the tank lost over the trip plus whatever was put in,
  // not the sum of every downward tick. Summing ticks counts each dip of a
  // float sensor as fuel consumed and never cancels it against the dip back
  // up, which roughly doubles the figure: replaying recorded telemetry, a
  // 39 km run measured 14.3 L that way against 7 L net.
  // Doubling is enough to push every trip past the 25 L/100km that scores
  // zero, and fuel carries 42% of the score — so before this, no trip longer
  // than 500 m could score above 57.89, and Green starts at 60.
  eco.messageCount = (eco.messageCount ?? 0) + 1;
  if (typeof message.fuelLevel === 'number') {
    eco.fuelSampleCount = (eco.fuelSampleCount ?? 0) + 1;
    const level = message.fuelLevel;

    if (typeof eco.lastFuelLevel === 'number') {
      const delta = level - eco.lastFuelLevel;
      if (delta >= config.refuelStepLiters) {
        eco.refuelLiters = (eco.refuelLiters ?? 0) + delta;
      }
    }

    eco.startFuelSamples ??= [];
    const start = eco.startFuelSamples;
    if (start.length < config.fuelEndpointSamples) start.push(level);

    eco.recentFuelSamples ??= [];
    const recent = eco.recentFuelSamples;
    recent.push(level);
    if (recent.length > config.fuelEndpointSamples) recent.shift();

    eco.lastFuelLevel = level;
    eco.hasFuel = true;
  }

  // RPM: probe rawData; accumulate avg/peak/over-rev when present.
  const rpm = extractRpm(message.rawData);
  if (rpm !== null) {
    eco.hasRpm = true;
    eco.rpmSum += rpm;
    eco.rpmCount += 1;
    if (rpm > eco.rpmPeak) eco.rpmPeak = rpm;
    if (rpm > overRevRpm) eco.rpmOverRevCount += 1;
  }

  // Reuse harsh events emitted by HarshEventCalculator for this message.
  for (const e of priorEvents) {
    if (e.type === 'HARSH_ACCELERATION') eco.harshAccelCount += 1;
    else if (e.type === 'HARSH_BRAKING') eco.harshBrakeCount += 1;
    else if (e.type === 'HARSH_CORNERING') eco.harshCornerCount += 1;
  }
}
