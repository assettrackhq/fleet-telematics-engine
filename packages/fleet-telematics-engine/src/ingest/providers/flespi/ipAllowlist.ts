/**
 * IPv4 CIDR allow-list matching for the Flespi webhook IP bypass.
 *
 * Kept dependency-free (no Fastify, no env reads) so the matching logic is
 * unit-testable in isolation; policy decisions live in auth.ts.
 */

export interface Cidr {
  /** Network address as a 32-bit unsigned int. */
  base: number;
  /** Netmask as a 32-bit unsigned int. */
  mask: number;
}

/** Parse dotted-quad IPv4 to a 32-bit unsigned int, or null when malformed. */
export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;

  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

/**
 * Normalize an address to plain IPv4 where possible.
 *
 * Node reports a proxy/socket peer as `::ffff:185.213.2.7` when the listener is
 * dual-stack, so the mapped form must be unwrapped before matching or every
 * comparison silently fails.
 */
export function toIpv4(address: string): string | null {
  const trimmed = address.trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  const candidate = mapped ? mapped[1] : trimmed;
  return ipv4ToInt(candidate) === null ? null : candidate;
}

/**
 * Parse one `a.b.c.d/len` entry (a bare address is treated as /32).
 * Returns null for anything malformed — callers MUST drop such entries rather
 * than widening the allow-list.
 */
export function parseCidr(entry: string): Cidr | null {
  const [addressPart, prefixPart, ...rest] = entry.trim().split('/');
  if (rest.length > 0) return null;

  const address = ipv4ToInt(addressPart);
  if (address === null) return null;

  let prefix = 32;
  if (prefixPart !== undefined) {
    if (!/^\d{1,2}$/.test(prefixPart)) return null;
    prefix = Number(prefixPart);
    if (prefix > 32) return null;
  }

  // `<<32` is undefined behaviour for JS shifts (it wraps to `<<0`), so the
  // /0 case is special-cased to an all-zero mask.
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { base: (address & mask) >>> 0, mask };
}

/**
 * Parse a comma/whitespace-separated CIDR list. Malformed entries are skipped.
 * Returns the parsed entries plus the rejected raw strings so the caller can
 * warn instead of failing open silently on a typo'd env var.
 */
export function parseCidrList(raw: string | undefined): { cidrs: Cidr[]; invalid: string[] } {
  const cidrs: Cidr[] = [];
  const invalid: string[] = [];
  if (!raw) return { cidrs, invalid };

  for (const entry of raw.split(/[,\s]+/).filter(Boolean)) {
    const parsed = parseCidr(entry);
    if (parsed) cidrs.push(parsed);
    else invalid.push(entry);
  }
  return { cidrs, invalid };
}

/** Whether `address` falls inside any of `cidrs`. Empty list never matches. */
export function isIpAllowed(address: string | undefined, cidrs: Cidr[]): boolean {
  if (!address || cidrs.length === 0) return false;

  const ipv4 = toIpv4(address);
  if (ipv4 === null) return false;

  const value = ipv4ToInt(ipv4);
  if (value === null) return false;

  return cidrs.some(({ base, mask }) => (value & mask) >>> 0 === base);
}
