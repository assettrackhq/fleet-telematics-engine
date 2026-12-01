/** Values identical to the `DeviceCommandType` enum Routly stores on a command. */
export type DeviceCommandType =
  | 'ENGINE_STOP'
  | 'ENGINE_RESUME'
  | 'OUTPUT_ON'
  | 'OUTPUT_OFF'
  | 'REQUEST_POSITION'
  | 'REBOOT'
  | 'CUSTOM';

/**
 * The other direction.
 *
 * `TelemetryProvider` describes everything a gateway sends us. This describes
 * the small, optional part that goes back: a relay to cut, an output to close,
 * a position to ask for now. It is a separate interface rather than more
 * methods on the provider because most of the pipeline is inbound and a
 * provider that cannot talk back should not have to pretend it can.
 *
 * `supports` is honest about it. A provider lists only the commands it can
 * express in its own vocabulary, and a canonical type it cannot express is
 * refused at the route with a message naming the gateway, rather than being
 * approximated into something that does the wrong thing to a vehicle.
 */

interface CommandTarget {
  /** The provider's own device id, from `Device.providerDeviceId`. */
  providerDeviceId: string | null;
  /** IMEI or serial, from `Device.ident`. Some gateways address by this. */
  ident: string | null;
}

export interface CommandRequest {
  type: DeviceCommandType;
  target: CommandTarget;
  /** Type-specific arguments: `{ text }` for CUSTOM, `{ index }` for outputs. */
  payload: Record<string, unknown>;
  /** How long the gateway may hold the command for an offline device. */
  ttlSeconds?: number;
}

/** Where a queued command stands at the gateway. */
export type CommandOutcome =
  | { state: 'pending' }
  | { state: 'executed'; response: unknown; at: Date | null }
  | { state: 'failed'; reason: string };

export interface CommandResult {
  /** The gateway's own id for the queued command, when it returns one. */
  providerRef: string | null;
}

/**
 * Thrown when a gateway refuses a command. The message reaches the operator,
 * so it says what the gateway said rather than being rewritten.
 */
export class CommandError extends Error {
  constructor(
    message: string,
    /** True when retrying could work — a timeout rather than a bad request. */
    readonly isTransient = false
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export interface CommandCapable {
  /** Canonical types this gateway can express. Never approximated. */
  readonly supports: readonly DeviceCommandType[];
  send(request: CommandRequest): Promise<CommandResult>;
  /**
   * Whether the device ran a command we queued. Optional: a gateway that does
   * not report back leaves the row at `SENT`, which is all it can honestly say.
   */
  fetchOutcome?(providerRef: string, target: CommandRequest['target']): Promise<CommandOutcome>;
  /** Withdraws a command still waiting in the gateway's queue. */
  cancel?(providerRef: string, target: CommandRequest['target']): Promise<void>;
}

/**
 * How long to wait on a gateway before giving up.
 *
 * Short on purpose: this runs inside the request an operator is watching, and
 * a command that has not been accepted in ten seconds is better reported as
 * failed than left spinning. The row stays, so it can be sent again.
 */
const COMMAND_TIMEOUT_MS = 10_000;

/** One fetch, with the timeout applied and the gateway's words preserved. */
export async function postToGateway(
  url: string,
  init: RequestInit & { headers: Record<string, string> }
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMMAND_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CommandError(`Gateway did not answer: ${reason}`, true);
  } finally {
    clearTimeout(timer);
  }
}
