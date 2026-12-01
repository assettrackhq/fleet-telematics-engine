import {
  type CommandCapable,
  CommandError,
  type CommandRequest,
  type CommandResult,
  type DeviceCommandType,
  postToGateway,
} from '../commands.js';

/**
 * Commands, over Traccar's own REST API.
 *
 * `POST /api/commands/send` with `{ deviceId, type, attributes }`. Traccar
 * holds a command for a device that is offline and delivers it on reconnect,
 * which is exactly the semantics `SENT` claims: the gateway took it.
 *
 * Traccar addresses devices by its own numeric id, which is what
 * `Device.providerDeviceId` holds for a Traccar fleet. A vehicle without one
 * is a configuration mistake and is refused rather than guessed at.
 *
 * Authentication is a bearer token — Traccar 5 and later issue one under
 * Settings → User → Tokens. Basic auth also works there, but a token can be
 * scoped and revoked without changing somebody's password.
 */

/** Canonical type to Traccar's vocabulary. Missing means it cannot carry it. */
const TRACCAR_TYPE: Partial<Record<DeviceCommandType, string>> = {
  ENGINE_STOP: 'engineStop',
  ENGINE_RESUME: 'engineResume',
  OUTPUT_ON: 'outputControl',
  OUTPUT_OFF: 'outputControl',
  REQUEST_POSITION: 'positionSingle',
  REBOOT: 'rebootDevice',
  CUSTOM: 'custom',
};

export interface TraccarCommandConfig {
  /** Base URL of the Traccar server, no trailing slash. */
  url: string;
  token: string;
}

function attributesFor(request: CommandRequest): Record<string, unknown> {
  if (request.type === 'CUSTOM') {
    const text = request.payload.text;
    if (typeof text !== 'string' || text.trim() === '') {
      throw new CommandError('A custom command needs text to send');
    }
    return { data: text };
  }

  if (request.type === 'OUTPUT_ON' || request.type === 'OUTPUT_OFF') {
    // Traccar's outputControl takes the output index and the state to set.
    const index = Number(request.payload.index ?? 1);
    if (!Number.isInteger(index) || index < 1) {
      throw new CommandError('Output index must be a positive whole number');
    }
    return { index, data: request.type === 'OUTPUT_ON' ? '1' : '0' };
  }

  return {};
}

export class TraccarCommands implements CommandCapable {
  readonly supports: readonly DeviceCommandType[] = Object.keys(
    TRACCAR_TYPE
  ) as DeviceCommandType[];

  constructor(private readonly config: TraccarCommandConfig) {}

  async send(request: CommandRequest): Promise<CommandResult> {
    const type = TRACCAR_TYPE[request.type];
    if (!type) throw new CommandError(`Traccar cannot carry ${request.type}`);

    const deviceId = Number(request.target.providerDeviceId);
    if (!Number.isInteger(deviceId)) {
      throw new CommandError('This vehicle has no Traccar device id');
    }

    const response = await postToGateway(`${this.config.url}/api/commands/send`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.token}`,
      },
      body: JSON.stringify({ deviceId, type, attributes: attributesFor(request) }),
    });

    if (!response.ok) {
      // Traccar answers a refusal in plain text, and it is usually the useful
      // part — "Command type not supported" names the real problem.
      const detail = (await response.text().catch(() => '')).slice(0, 300).trim();
      throw new CommandError(
        detail || `Traccar refused the command (HTTP ${response.status})`,
        response.status >= 500
      );
    }

    const body = (await response.json().catch(() => null)) as { id?: number } | null;
    return { providerRef: body?.id ? String(body.id) : null };
  }
}
