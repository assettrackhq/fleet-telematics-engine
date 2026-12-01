import {
  type CommandCapable,
  CommandError,
  type CommandRequest,
  type CommandResult,
  type DeviceCommandType,
  postToGateway,
} from '../commands.js';

/**
 * Commands, for a gateway of your own.
 *
 * The generic HTTP provider accepts any JSON webhook on the way in; this is the
 * matching half on the way out. Routly POSTs the canonical command to a URL you
 * configure and your side turns it into whatever your trackers speak:
 *
 * ```json
 * { "type": "ENGINE_STOP", "providerDeviceId": "358...", "ident": "358...",
 *   "payload": {}, "issuedAt": "2026-09-22T10:00:00.000Z" }
 * ```
 *
 * Answer 2xx to accept it. A JSON body with an `id` is kept as the reference;
 * anything else in the body is ignored. A non-2xx is reported to the operator
 * with your response body as the reason, so it is worth writing one.
 *
 * Every canonical type is offered, because the contract is yours: this provider
 * is the escape hatch for exactly the trackers the other two cannot address.
 */

const ALL: readonly DeviceCommandType[] = [
  'ENGINE_STOP',
  'ENGINE_RESUME',
  'OUTPUT_ON',
  'OUTPUT_OFF',
  'REQUEST_POSITION',
  'REBOOT',
  'CUSTOM',
];

export interface GenericCommandConfig {
  url: string;
  /** Sent as `X-Routly-Signature`, so your endpoint can refuse a stranger. */
  secret?: string;
}

export class GenericHttpCommands implements CommandCapable {
  readonly supports = ALL;

  constructor(private readonly config: GenericCommandConfig) {}

  async send(request: CommandRequest): Promise<CommandResult> {
    const response = await postToGateway(this.config.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.config.secret ? { 'x-routly-signature': this.config.secret } : {}),
      },
      body: JSON.stringify({
        type: request.type,
        providerDeviceId: request.target.providerDeviceId,
        ident: request.target.ident,
        payload: request.payload,
        issuedAt: new Date().toISOString(),
      }),
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300).trim();
      throw new CommandError(
        detail || `The command endpoint refused it (HTTP ${response.status})`,
        response.status >= 500
      );
    }

    const body = (await response.json().catch(() => null)) as { id?: string | number } | null;
    return { providerRef: body?.id === undefined ? null : String(body.id) };
  }
}
