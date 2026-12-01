import {
  type CommandCapable,
  CommandError,
  type CommandOutcome,
  type CommandRequest,
  type CommandResult,
  type DeviceCommandType,
  postToGateway,
} from '../commands.js';

/**
 * Commands, over Flespi's gateway API.
 *
 * `POST /gw/devices/{id}/commands-queue` with `[{ name, properties }]` and an
 * `Authorization: FlespiToken …` header. The queue rather than the immediate
 * endpoint, because a device that is not currently connected should still get
 * the command when it comes back — which is what `SENT` means here.
 *
 * note: CUSTOM only, deliberately. Flespi's command names are per protocol —
 * a Teltonika takes `setdigout`, another family takes something else entirely —
 * and there is no canonical `engineStop` to map onto. Sending an approximation
 * to a relay is not a mistake worth making, so everything else is refused with
 * the gateway named. The upgrade path is a per-fleet mapping from canonical
 * type to command text, discovered from
 * `GET /gw/devices/{id}?fields=commands`, which is the endpoint that tells you
 * what a given device actually accepts.
 */

const FLESPI_URL = 'https://flespi.io';

export interface FlespiCommandConfig {
  token: string;
}

export class FlespiCommands implements CommandCapable {
  readonly supports: readonly DeviceCommandType[] = ['CUSTOM'];

  constructor(private readonly config: FlespiCommandConfig) {}

  async send(request: CommandRequest): Promise<CommandResult> {
    if (request.type !== 'CUSTOM') {
      throw new CommandError(
        `Flespi carries custom commands only; ${request.type} has no protocol-independent form`
      );
    }

    const text = request.payload.text;
    if (typeof text !== 'string' || text.trim() === '') {
      throw new CommandError('A custom command needs text to send');
    }

    const deviceId = request.target.providerDeviceId;
    if (!deviceId) throw new CommandError('This vehicle has no Flespi device id');

    const response = await postToGateway(
      `${FLESPI_URL}/gw/devices/${encodeURIComponent(deviceId)}/commands-queue`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `FlespiToken ${this.config.token}`,
        },
        body: JSON.stringify([
          {
            name: 'custom',
            properties: { text: text.trim() },
            ...(request.ttlSeconds ? { ttl: request.ttlSeconds } : {}),
          },
        ]),
      }
    );

    const body = (await response.json().catch(() => null)) as {
      result?: Array<{ id?: number }>;
      errors?: Array<{ reason?: string }>;
    } | null;

    if (!response.ok) {
      const reason = body?.errors?.[0]?.reason;
      throw new CommandError(
        reason || `Flespi refused the command (HTTP ${response.status})`,
        response.status >= 500
      );
    }

    const queued = body?.result?.[0]?.id;
    return { providerRef: queued ? String(queued) : null };
  }

  /**
   * `GET …/commands-result/{id}`: empty until the device answers, then
   * `executed` says whether it ran the command and `response` carries its reply.
   */
  async fetchOutcome(
    providerRef: string,
    target: CommandRequest['target']
  ): Promise<CommandOutcome> {
    const response = await this.call(
      'GET',
      `${this.devicePath(target)}/commands-result/${encodeURIComponent(providerRef)}`
    );
    if (response.status === 404) return { state: 'pending' };
    const body = (await response.json().catch(() => null)) as {
      result?: Array<{ executed?: boolean; response?: unknown; timestamp?: number }>;
    } | null;
    if (!response.ok) {
      throw new CommandError(`Flespi result lookup failed (HTTP ${response.status})`, true);
    }
    const result = body?.result?.[0];
    if (!result) return { state: 'pending' };
    if (result.executed === false) {
      return { state: 'failed', reason: 'The device reported the command as not executed' };
    }
    return {
      state: 'executed',
      response: result.response ?? null,
      at: typeof result.timestamp === 'number' ? new Date(result.timestamp * 1000) : null,
    };
  }

  /** `DELETE …/commands-queue/{id}`. A command already gone from the queue is fine. */
  async cancel(providerRef: string, target: CommandRequest['target']): Promise<void> {
    const response = await this.call(
      'DELETE',
      `${this.devicePath(target)}/commands-queue/${encodeURIComponent(providerRef)}`
    );
    if (!response.ok && response.status !== 404) {
      throw new CommandError(
        `Flespi would not withdraw the command (HTTP ${response.status})`,
        true
      );
    }
  }

  private devicePath(target: CommandRequest['target']): string {
    if (!target.providerDeviceId) throw new CommandError('This vehicle has no Flespi device id');
    return `${FLESPI_URL}/gw/devices/${encodeURIComponent(target.providerDeviceId)}`;
  }

  private call(method: 'GET' | 'DELETE', url: string): Promise<Response> {
    return postToGateway(url, {
      method,
      headers: { authorization: `FlespiToken ${this.config.token}` },
    });
  }
}
