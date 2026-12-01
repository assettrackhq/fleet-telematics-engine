// ABOUTME: A device's sensor mapping, validated; an invalid one is ignored rather than failing the whole batch.

import { type SensorDefinitions, sensorDefinitionsSchema } from 'fleet-telematics-ingest';
import type { DeviceRow } from '../repos/devices.js';

export function definitionsOf(device: DeviceRow): SensorDefinitions | undefined {
  const parsed = sensorDefinitionsSchema.safeParse(device.sensors);
  return parsed.success && Object.keys(parsed.data).length > 0 ? parsed.data : undefined;
}
