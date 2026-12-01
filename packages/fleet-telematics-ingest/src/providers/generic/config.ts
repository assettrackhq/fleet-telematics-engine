import { z } from 'zod';

/**
 * Field mapping configuration for the Generic HTTP provider.
 * Maps standard telemetry fields to JSON paths in the incoming payload.
 * Paths support dot-notation (e.g. "gps.lat", "device.speed").
 */
const fieldMappingSchema = z.object({
  /** Path to the timestamp field (unix seconds or ISO string) */
  timestamp: z.string().default('timestamp'),
  /** Path to the device identifier (IMEI / serial) */
  ident: z.string().default('ident'),
  /** Path to latitude */
  latitude: z.string().default('latitude'),
  /** Path to longitude */
  longitude: z.string().default('longitude'),
  /** Path to speed (km/h) */
  speed: z.string().optional(),
  /** Path to course/heading (degrees) */
  course: z.string().optional(),
  /** Path to altitude (meters) */
  altitude: z.string().optional(),
  /** Path to ignition status (boolean or 0/1) */
  ignition: z.string().optional(),
  /** Path to fuel level (liters) */
  fuelLevel: z.string().optional(),
  /** Path to odometer / mileage (km) */
  mileage: z.string().optional(),
  /** Path to battery voltage (V) */
  batteryVoltage: z.string().optional(),
  /** Path to external power voltage (V) */
  externalVoltage: z.string().optional(),
  /** Path to satellite count */
  satellites: z.string().optional(),
  /** Path to driver identification key (iButton / RFID / driver key) */
  driverKey: z.string().optional(),
});

export type FieldMapping = z.infer<typeof fieldMappingSchema>;

/** Default field mappings — works with flat JSON payloads using standard names */
const DEFAULT_FIELD_MAPPING: FieldMapping = fieldMappingSchema.parse({});

/**
 * Load field mapping from the JSON object the host configured.
 * Falls back to defaults if not set or invalid.
 */
export function loadFieldMapping(raw?: string): FieldMapping {
  if (!raw) return DEFAULT_FIELD_MAPPING;

  try {
    const parsed = JSON.parse(raw);
    return fieldMappingSchema.parse(parsed);
  } catch {
    return DEFAULT_FIELD_MAPPING;
  }
}
