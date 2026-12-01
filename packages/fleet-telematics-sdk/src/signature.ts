// ABOUTME: Verifies the `Fleet-Engine-Signature` header of a webhook delivery.
// ABOUTME: WebCrypto only, so it runs on Node, Deno, Bun, workers and browsers alike.

const encoder = new TextEncoder();

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/**
 * True when `header` (`sha256=<hex>`) is the HMAC-SHA256 of the exact `body`
 * bytes under `secret`. Pass the body as received, before any JSON parsing.
 * The comparison is done by `crypto.subtle.verify`, which is constant-time.
 */
export async function verifyWebhookSignature(
  body: string | Uint8Array,
  header: string | null | undefined,
  secret: string
): Promise<boolean> {
  if (!header?.startsWith('sha256=')) return false;
  const signature = fromHex(header.slice('sha256='.length));
  if (!signature) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const data = typeof body === 'string' ? encoder.encode(body) : new Uint8Array(body);
  return crypto.subtle.verify('HMAC', key, signature, data);
}
