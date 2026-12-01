import type { NormalizedMessage, SensorConfig } from '../types.js';

/** Values identical to the `TelemetryProvider` enum Routly stores on a device. */
export type ProviderId = 'flespi' | 'traccar' | 'generic';

/**
 * The part of an HTTP request a provider reads to authenticate it. Fastify's
 * request satisfies it structurally, so the package needs no web framework.
 */
export interface IngestRequest {
  headers: Record<string, string | string[] | undefined>;
  ip: string;
  query?: unknown;
  /** The body exactly as received, for providers that sign it. */
  rawBody?: string;
}

/**
 * Raw message from any telemetry provider (provider-agnostic envelope)
 */
export interface RawMessage {
  [key: string]: unknown;
}

/**
 * Keys used to look up which vehicle a message belongs to
 */
export interface DeviceLookupKey {
  /** Provider-specific device ID (e.g. Flespi device.id, Wialon unit ID) */
  providerDeviceId?: string;
  /** Universal device identifier (IMEI / serial number) */
  ident?: string;
}

/**
 * Result of webhook authentication check
 * null = authenticated, object = error response to send
 */
export interface WebhookAuthResult {
  code: number;
  body: { success: false; error: string };
}

/**
 * Core interface that every telemetry provider must implement.
 *
 * A provider handles the vendor-specific parts of the pipeline:
 * - Authenticating incoming webhooks
 * - Parsing the raw HTTP body into individual messages
 * - Extracting device lookup keys for vehicle matching
 * - Normalizing raw messages into the standard NormalizedMessage format
 *
 * Everything downstream (deduplication, calculators, ClickHouse storage,
 * event processing) operates on NormalizedMessage and is provider-agnostic.
 */
export interface TelemetryProvider {
  /** Unique provider identifier (used in webhook URL: POST /webhook/:provider) */
  readonly id: ProviderId;
  /** Human-readable provider name */
  readonly name: string;

  /**
   * Verify the incoming webhook request is authentic.
   * Return null if valid, or an error result to short-circuit the request.
   */
  verifyAuth(request: IngestRequest, secret?: string): WebhookAuthResult | null;

  /**
   * Parse the raw HTTP body into an array of raw messages.
   * Return null if the payload format is unrecognized.
   */
  parsePayload(body: unknown): RawMessage[] | null;

  /**
   * Extract device lookup keys from a single raw message.
   * Used to match the message to a Vehicle in the database.
   */
  extractDeviceKey(raw: RawMessage): DeviceLookupKey;

  /**
   * Normalize a raw message into the standard NormalizedMessage format.
   * Uses the vehicle's SensorConfig for field mapping and unit conversion.
   * Return null if the message should be skipped (invalid timestamp, etc.).
   */
  normalize(raw: RawMessage, config: SensorConfig): NormalizedMessage | null;
}
