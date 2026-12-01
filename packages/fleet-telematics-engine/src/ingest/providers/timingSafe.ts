import crypto from 'node:crypto';

/**
 * Constant-time comparison of two utf8 strings.
 *
 * `crypto.timingSafeEqual` throws when the buffers differ in length, so every
 * caller has to check that first or a wrong-length secret becomes a 500 instead
 * of a 401. Two of the telemetry providers had each grown a private copy of
 * exactly this; this is the one they now share.
 *
 * The length of the secret still leaks, which is inherent to comparing buffers
 * and not worth hiding for an operator-chosen shared secret.
 */
export function timingSafeEqualUtf8(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
