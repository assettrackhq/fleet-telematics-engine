import { z } from 'zod';
import { TRIP_DETECTION_SOURCES } from './tripProfile.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const durationMs = z.number().int().positive().max(DAY_MS);
const positive = z.number().positive();
/** A sensor of the unit, by the name it is read with; checked against its list at ingest. */
const sensorName = z.string().min(1).max(64).nullable();

/**
 * The trip profile's fields (#115). Flat, so a unit or group layer can change
 * one threshold and inherit the rest. Kept apart from the rules between fields
 * because zod refuses `.partial()` on a refined schema — and rightly: a diff
 * cannot satisfy a rule about two fields when it may carry only one of them.
 */
export const tripShape = {
  detection: z
    .array(z.enum(TRIP_DETECTION_SOURCES))
    .min(1)
    .max(TRIP_DETECTION_SOURCES.length)
    .refine((sources) => new Set(sources).size === sources.length, {
      message: 'detection lists a source twice',
    }),
  speedThreshold: positive.max(200),
  idleTimeoutMs: durationMs,
  minTripDurationMs: durationMs,
  minTripDistanceKm: z.number().min(0).max(1000),
  minMovingSpeed: positive.max(200),
  minMovingMs: durationMs,
  ignitionOffGraceMs: durationMs,
  maxGapMs: z.number().int().min(0).max(DAY_MS),
  maxValidSpeedKmh: z.number().min(0).max(500),
  ignitionSensor: sensorName,
  privateSensor: sensorName,
};

export const tripProfileSchema = z
  .object(tripShape)
  .refine((v) => v.minMovingSpeed <= v.speedThreshold * 2, {
    // A moving speed far above the stop threshold leaves a band where the
    // vehicle is neither stopped nor moving, and trips never open.
    message: 'minMovingSpeed must not be far above speedThreshold',
    path: ['minMovingSpeed'],
  })
  .refine((v) => v.maxValidSpeedKmh === 0 || v.maxValidSpeedKmh > v.speedThreshold, {
    // Every moving fix would be a jump, and no trip would cover any distance.
    message: 'maxValidSpeedKmh must be above speedThreshold, or 0 for off',
    path: ['maxValidSpeedKmh'],
  });
