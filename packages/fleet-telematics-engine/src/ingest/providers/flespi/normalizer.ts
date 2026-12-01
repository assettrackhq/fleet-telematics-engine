import { buildNormalizedMessage } from '../../normalizer/formatters.js';
import type { FlespiMessage, NormalizedMessage, SensorConfig } from '../../types.js';
import type { DeviceLookupKey, RawMessage } from '../types.js';

/**
 * Extract device lookup keys from a Flespi message.
 * Flespi uses numeric `device.id` and string `ident` (IMEI).
 */
export function extractFlespiDeviceKey(raw: RawMessage): DeviceLookupKey {
  const deviceId = raw['device.id'];
  const ident = raw.ident;

  return {
    providerDeviceId: deviceId != null ? String(deviceId) : undefined,
    ident: typeof ident === 'string' ? ident : undefined,
  };
}

/**
 * Normalize a Flespi raw message into the standard NormalizedMessage format.
 * Delegates to the existing normalizer/formatters module.
 */
export function normalizeFlespiMessage(
  raw: RawMessage,
  config: SensorConfig
): NormalizedMessage | null {
  const flespiMsg = raw as FlespiMessage;
  const rawDeviceId = flespiMsg['device.id'];
  const deviceId = rawDeviceId != null ? String(rawDeviceId) : undefined;
  const ident = flespiMsg.ident;

  return buildNormalizedMessage(flespiMsg, config, deviceId, ident);
}
