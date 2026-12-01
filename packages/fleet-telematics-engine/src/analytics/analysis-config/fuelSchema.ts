import { z } from 'zod';
import { DRAIN_IGNITION_MODES, FUEL_CONSUMPTION_METHODS } from './fuelProfile.js';

const durationMs = z
  .number()
  .int()
  .min(0)
  .max(24 * 60 * 60 * 1000);
const positive = z.number().positive();

/**
 * The fuel module's fields (#114). Flat, so a vehicle layer can change one
 * threshold and inherit the rest from the organisation.
 */
const fuelProfileShape = {
  enabled: z.boolean(),
  /**
   * Sensor ids from the unit's list — its own, or `mapping:<name>` from the
   * shared mapping it reads (#196); checked against it at ingest, not here.
   */
  levelSensors: z.array(z.string().min(1).max(80)).max(8),
  minFillLiters: positive.max(1000),
  fillSettleMs: durationMs.max(60 * 60 * 1000),
  ignoreFillWhileMoving: z.boolean(),
  fillMergeMs: durationMs,
  minDrainLiters: positive.max(1000),
  // Above roughly a litre a second nothing physical is doing it; see the note
  // in FuelCalculator on the drains that turned out to be a swinging float.
  maxDrainRateLps: positive.max(10),
  detectDrainWhileMoving: z.boolean(),
  drainIgnition: z.enum(DRAIN_IGNITION_MODES),
  drainTimeThresholdMs: durationMs.positive(),
  drainMergeMs: durationMs,
  smoothingWindow: z.number().int().min(1).max(20),
  noiseFilterLiters: z.number().min(0).max(100),
  maxJumpLiters: positive.max(10000),
  movingSpeedKmh: z.number().min(0).max(200),
  consumptionMethod: z.enum(FUEL_CONSUMPTION_METHODS),
  normLPer100Km: z.number().min(0).max(200),
  normIdleLPerHour: z.number().min(0).max(50),
  seasonalMultiplier: z.number().min(0.5).max(3),
  seasonalMonths: z.array(z.number().int().min(1).max(12)).max(12),
};

export const fuelProfileSchema = z.object(fuelProfileShape);
