import crypto from 'node:crypto';
import { z } from 'zod';
import { getNestedValue } from '../../normalizer/parsers.js';
import {
  normalizeTimestamp,
  validateLatitude,
  validateLongitude,
} from '../../normalizer/validators.js';
import type { NormalizedMessage, SensorConfig } from '../../types.js';
import type { GenericEnv } from '../env.js';
import type {
  DeviceLookupKey,
  IngestRequest,
  ProviderId,
  RawMessage,
  TelemetryProvider,
  WebhookAuthResult,
} from '../types.js';
import { type FieldMapping, loadFieldMapping } from './config.js';

const arraySchema = z.array(z.record(z.string(), z.unknown()));
const wrappedSchema = z.object({ messages: z.array(z.record(z.string(), z.unknown())) });

/**
 * Generic HTTP telemetry provider.
 *
 * Accepts any JSON webhook payload and maps fields using configurable
 * dot-notation paths. Useful for custom integrations, Wialon Retranslator,
 * or any telematics platform that can send HTTP webhooks.
 *
 * Configure via `fieldMapping` of `GenericEnv` (JSON object)
 * or pass fieldMapping in the constructor.
 */
export class GenericHttpProvider implements TelemetryProvider {
  readonly id: ProviderId = 'generic';
  readonly name = 'Generic HTTP';
  private fieldMapping: FieldMapping;

  constructor(
    private readonly env: () => GenericEnv,
    fieldMapping?: Partial<FieldMapping>
  ) {
    const base = loadFieldMapping(env().fieldMapping);
    this.fieldMapping = fieldMapping ? { ...base, ...fieldMapping } : base;
  }

  verifyAuth(request: IngestRequest, secret?: string): WebhookAuthResult | null {
    const env = this.env();
    if (env.allowUnauthenticatedIngest) return null;

    const webhookSecret = secret ?? env.webhookSecret;
    if (!webhookSecret) {
      return { code: 500, body: { success: false, error: 'Webhook secret not configured' } };
    }

    const headerSecret = request.headers['x-webhook-secret'] as string | undefined;
    if (!headerSecret) {
      return { code: 401, body: { success: false, error: 'Missing x-webhook-secret header' } };
    }

    try {
      const isValid = crypto.timingSafeEqual(
        Buffer.from(headerSecret, 'utf8'),
        Buffer.from(webhookSecret, 'utf8')
      );
      if (isValid) return null;
    } catch {
      // Length mismatch
    }
    return { code: 401, body: { success: false, error: 'Invalid webhook secret' } };
  }

  parsePayload(body: unknown): RawMessage[] | null {
    const arrayResult = arraySchema.safeParse(body);
    if (arrayResult.success) return arrayResult.data;

    const wrappedResult = wrappedSchema.safeParse(body);
    if (wrappedResult.success) return wrappedResult.data.messages;

    // Single message object
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return [body as RawMessage];
    }

    return null;
  }

  extractDeviceKey(raw: RawMessage): DeviceLookupKey {
    const ident = getNestedValue(raw, this.fieldMapping.ident);
    return {
      ident: ident != null ? String(ident) : undefined,
    };
  }

  normalize(raw: RawMessage, _config: SensorConfig): NormalizedMessage | null {
    const fm = this.fieldMapping;

    // Required fields
    const rawTs = getNestedValue(raw, fm.timestamp);
    const ts = parseTimestamp(rawTs);
    if (!ts) return null;

    const rawLat = getNestedValue(raw, fm.latitude);
    const rawLon = getNestedValue(raw, fm.longitude);
    const lat = validateLatitude(rawLat);
    const lon = validateLongitude(rawLon);

    const ident = getNestedValue(raw, fm.ident);

    return {
      ident: ident != null ? String(ident) : undefined,
      timestamp: ts,
      lat,
      lon,
      altitude: toNumberOrNull(fm.altitude ? getNestedValue(raw, fm.altitude) : undefined),
      speed: toNumberOrNull(fm.speed ? getNestedValue(raw, fm.speed) : undefined),
      course: toNumberOrNull(fm.course ? getNestedValue(raw, fm.course) : undefined),
      satellites: toNumberOrNull(fm.satellites ? getNestedValue(raw, fm.satellites) : undefined),
      hdop: null,
      positionValid: lat !== null && lon !== null,
      ignition: toBooleanOrNull(fm.ignition ? getNestedValue(raw, fm.ignition) : undefined),
      movement: null,
      gsmSignal: null,
      batteryVoltage: toNumberOrNull(
        fm.batteryVoltage ? getNestedValue(raw, fm.batteryVoltage) : undefined
      ),
      externalVoltage: toNumberOrNull(
        fm.externalVoltage ? getNestedValue(raw, fm.externalVoltage) : undefined
      ),
      fuelLevel: toNumberOrNull(fm.fuelLevel ? getNestedValue(raw, fm.fuelLevel) : undefined),
      mileage: toNumberOrNull(fm.mileage ? getNestedValue(raw, fm.mileage) : undefined),
      driverKey: fm.driverKey
        ? toDriverKeyOrUndefined(getNestedValue(raw, fm.driverKey))
        : undefined,
      rawData: raw,
    };
  }
}

function toDriverKeyOrUndefined(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value === 0) return undefined;
    return String(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || /^0+$/.test(trimmed)) return undefined;
    return trimmed;
  }
  return undefined;
}

function parseTimestamp(value: unknown): Date | null {
  if (typeof value === 'number') return normalizeTimestamp(value);
  if (typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function toNumberOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toBooleanOrNull(value: unknown): boolean | null {
  if (value == null) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return null;
}
