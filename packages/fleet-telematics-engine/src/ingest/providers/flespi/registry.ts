/**
 * Flespi's registry, read with a partner's own token.
 *
 * The existing Flespi code in this directory is about *ingestion* — a webhook
 * arrives, a message is normalised, a device is matched by ident. Nothing asked
 * Flespi what it knows. That left the device pool derived from observed
 * telemetry (`admin/fleetHealth.queries.ts`), so a box that had been registered
 * but never connected was invisible, which is exactly the box an integrator
 * needs to hand to a customer.
 *
 * Two endpoints, both plain reads:
 *   GET /gw/channels/all  — the partner's channels
 *   GET /gw/devices/all   — every device the token can see
 *
 * Flespi answers 200 with `{ result: [...] }`, or an error status with
 * `{ errors: [{ code, reason }] }`.
 */

const REGISTRY_TIMEOUT_MS = 15_000;

export class FlespiRegistryError extends Error {
  constructor(
    message: string,
    /** True for a bad or expired token, which is the partner's problem to fix. */
    readonly isAuthFailure = false
  ) {
    super(message);
    this.name = 'FlespiRegistryError';
  }
}

export interface FlespiChannel {
  providerChannelId: string;
  name: string;
  protocolName: string | null;
}

export interface FlespiDevice {
  providerDeviceId: string;
  providerChannelId: string | null;
  name: string;
  ident: string | null;
  deviceTypeName: string | null;
  phone: string | null;
  configuration: Record<string, unknown> | null;
}

interface FlespiEnvelope {
  result?: unknown;
  errors?: { code?: number; reason?: string }[];
}

function reasonFrom(body: FlespiEnvelope | null, status: number): string {
  const reason = body?.errors?.map((error) => error.reason).filter(Boolean)[0];
  return reason || `Flespi answered ${status}`;
}

async function get(token: string, baseUrl: string, path: string): Promise<unknown[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REGISTRY_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `FlespiToken ${token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new FlespiRegistryError(`Could not reach Flespi: ${detail}`);
  } finally {
    clearTimeout(timer);
  }

  const body = (await response.json().catch(() => null)) as FlespiEnvelope | null;

  if (!response.ok) {
    throw new FlespiRegistryError(
      reasonFrom(body, response.status),
      response.status === 401 || response.status === 403
    );
  }

  return Array.isArray(body?.result) ? body.result : [];
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : typeof value === 'number'
      ? String(value)
      : null;

export async function listChannels(token: string, baseUrl: string): Promise<FlespiChannel[]> {
  const rows = await get(token, baseUrl, '/gw/channels/all');

  return rows.flatMap((row) => {
    const channel = row as Record<string, unknown>;
    const id = text(channel.id);
    if (!id) return [];
    return [
      {
        providerChannelId: id,
        name: text(channel.name) ?? `Channel ${id}`,
        protocolName: text(channel.protocol_name),
      },
    ];
  });
}

export async function listDevices(token: string, baseUrl: string): Promise<FlespiDevice[]> {
  const rows = await get(token, baseUrl, '/gw/devices/all');

  return rows.flatMap((row) => {
    const device = row as Record<string, unknown>;
    const id = text(device.id);
    if (!id) return [];

    const configuration =
      device.configuration && typeof device.configuration === 'object'
        ? (device.configuration as Record<string, unknown>)
        : null;

    return [
      {
        providerDeviceId: id,
        providerChannelId: text(device.channel_id),
        name: text(device.name) ?? `Device ${id}`,
        // The identifier a tracker reports is the device's `configuration.ident`
        // for every protocol Flespi models this way; `device_ident` is what the
        // older gateway build returned for the same field.
        ident: text(configuration?.ident) ?? text(device.device_ident),
        deviceTypeName: text(device.device_type_name),
        phone: text(configuration?.phone) ?? text(device.phone),
        configuration,
      },
    ];
  });
}

/**
 * Does this token work? Asks for the channel list, because a token with no
 * rights to it is a token that cannot do anything useful here either.
 */
export async function checkToken(
  token: string,
  baseUrl: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await listChannels(token, baseUrl);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
