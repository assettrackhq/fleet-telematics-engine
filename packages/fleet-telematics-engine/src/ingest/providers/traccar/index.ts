import { z } from 'zod';
import type { NormalizedMessage, SensorConfig } from '../../types.js';
import type { TraccarEnv } from '../env.js';
import { timingSafeEqualUtf8 } from '../timingSafe.js';
import type {
  DeviceLookupKey,
  IngestRequest,
  ProviderId,
  RawMessage,
  TelemetryProvider,
  WebhookAuthResult,
} from '../types.js';
import { loadTraccarConfig, type TraccarConfig } from './config.js';
import { extractTraccarDeviceKey, normalizeTraccarMessage } from './normalizer.js';

const envelopeSchema = z.object({
  position: z.record(z.string(), z.unknown()),
  device: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Traccar telemetry provider.
 *
 * Lets a self-hosted [Traccar](https://www.traccar.org/) instance act as a
 * protocol gateway in front of Routly: Traccar decodes the device protocol
 * (200+ of them) and forwards decoded positions here with
 * `forward.type=json`. Nothing about the rest of the pipeline changes —
 * downstream everything operates on NormalizedMessage as usual.
 *
 * Why this exists next to the generic HTTP provider, which can also consume
 * Traccar's payload: Traccar reports speed in knots and distance in metres,
 * and the generic provider maps fields without converting units. Pointing it
 * at Traccar therefore requires defining computed attributes inside Traccar
 * first, which is easy to get wrong and silently produces null speed. This
 * provider does the conversion on ingest, so a stock Traccar works unmodified.
 *
 * Configure with `webhookSecret` (see verifyAuth) plus the optional
 * `timeSource` / `mileageSource` / `speedUnit` of `TraccarEnv`.
 */
export class TraccarProvider implements TelemetryProvider {
  readonly id: ProviderId = 'traccar';
  readonly name = 'Traccar';
  private config: TraccarConfig;

  constructor(
    private readonly env: () => TraccarEnv,
    config?: Partial<TraccarConfig>
  ) {
    const base = loadTraccarConfig(env());
    this.config = config ? { ...base, ...config } : base;
  }

  /**
   * Shared-secret header, matching Traccar's single `forward.header` entry:
   *
   *   <entry key='forward.header'>x-webhook-secret: YOUR_SECRET</entry>
   *
   * There is no signature to verify — Traccar does not sign forwarded
   * positions — so a missing secret closes the endpoint in every environment
   * rather than opening it. Restrict the route at the network layer as well;
   * see the Traccar gateway guide.
   */
  verifyAuth(request: IngestRequest, secret?: string): WebhookAuthResult | null {
    const env = this.env();
    if (env.allowUnauthenticatedIngest) return null;

    const expected = secret ?? env.webhookSecret;
    if (!expected) {
      return { code: 500, body: { success: false, error: 'Webhook secret not configured' } };
    }

    const provided = request.headers['x-webhook-secret'];
    if (typeof provided !== 'string') {
      return { code: 401, body: { success: false, error: 'Missing x-webhook-secret header' } };
    }

    if (timingSafeEqualUtf8(provided, expected)) return null;
    return { code: 401, body: { success: false, error: 'Invalid webhook secret' } };
  }

  /**
   * Traccar posts one `{ position, device }` object per position. An array of
   * them is accepted too, so a batching relay in front of Traccar works
   * without changes here.
   */
  parsePayload(body: unknown): RawMessage[] | null {
    if (Array.isArray(body)) {
      const batch = z.array(envelopeSchema).safeParse(body);
      return batch.success ? (batch.data as RawMessage[]) : null;
    }

    const single = envelopeSchema.safeParse(body);
    return single.success ? [single.data as RawMessage] : null;
  }

  extractDeviceKey(raw: RawMessage): DeviceLookupKey {
    return extractTraccarDeviceKey(raw);
  }

  /**
   * Traccar has already applied the device's protocol decoding, so the
   * vehicle's SensorConfig is not consulted here — unlike Flespi, where field
   * paths vary by device. Per-vehicle values that live outside the message
   * (tank volume, initial mileage, speed limit) are still applied downstream.
   */
  normalize(raw: RawMessage, _config: SensorConfig): NormalizedMessage | null {
    return normalizeTraccarMessage(raw, this.config);
  }
}
