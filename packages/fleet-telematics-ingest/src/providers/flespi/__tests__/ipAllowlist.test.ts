import { describe, expect, it } from 'vitest';
import { ipv4ToInt, isIpAllowed, parseCidr, parseCidrList, toIpv4 } from '../ipAllowlist.js';

describe('ipv4ToInt', () => {
  it('parses dotted-quad addresses', () => {
    expect(ipv4ToInt('0.0.0.0')).toBe(0);
    expect(ipv4ToInt('255.255.255.255')).toBe(4294967295);
    expect(ipv4ToInt('185.213.2.7')).toBe(((185 << 24) | (213 << 16) | (2 << 8) | 7) >>> 0);
  });

  it('rejects malformed input rather than coercing it', () => {
    for (const bad of ['1.2.3', '1.2.3.4.5', '1.2.3.256', '1.2.3.-1', 'a.b.c.d', '', '1.2.3.04x']) {
      expect(ipv4ToInt(bad)).toBeNull();
    }
  });

  it('does not treat 255.255.255.255 as a negative number', () => {
    // A naive `<<` implementation overflows into a signed int here.
    expect(ipv4ToInt('255.255.255.255')).toBeGreaterThan(0);
  });
});

describe('toIpv4', () => {
  it('unwraps IPv4-mapped IPv6, which is how Node reports dual-stack peers', () => {
    expect(toIpv4('::ffff:185.213.2.7')).toBe('185.213.2.7');
    expect(toIpv4('::FFFF:10.0.0.1')).toBe('10.0.0.1');
  });

  it('passes through plain IPv4 and rejects real IPv6', () => {
    expect(toIpv4('185.213.2.7')).toBe('185.213.2.7');
    expect(toIpv4('2001:db8::1')).toBeNull();
    expect(toIpv4('::1')).toBeNull();
  });
});

describe('parseCidr', () => {
  it('treats a bare address as /32', () => {
    expect(parseCidr('10.0.0.1')).toEqual(parseCidr('10.0.0.1/32'));
  });

  it('masks the base address to the network address', () => {
    // 185.213.2.7/24 must normalize to the 185.213.2.0 network.
    expect(parseCidr('185.213.2.7/24')).toEqual(parseCidr('185.213.2.0/24'));
  });

  it('handles /0 without relying on undefined shift behaviour', () => {
    const cidr = parseCidr('0.0.0.0/0');
    expect(cidr).toEqual({ base: 0, mask: 0 });
    expect(isIpAllowed('8.8.8.8', [cidr!])).toBe(true);
  });

  it('rejects malformed entries instead of widening the allow-list', () => {
    for (const bad of ['185.213.2.0/33', '185.213.2.0/', '185.213.2.0/x', 'nope', '1.2.3.4/8/8']) {
      expect(parseCidr(bad)).toBeNull();
    }
  });
});

describe('parseCidrList', () => {
  it('accepts comma- and whitespace-separated entries', () => {
    const { cidrs, invalid } = parseCidrList('185.213.2.0/24, 10.0.0.0/8  192.168.1.1');
    expect(cidrs).toHaveLength(3);
    expect(invalid).toEqual([]);
  });

  it('reports invalid entries so a typo does not silently shrink the list', () => {
    const { cidrs, invalid } = parseCidrList('185.213.2.0/24,oops');
    expect(cidrs).toHaveLength(1);
    expect(invalid).toEqual(['oops']);
  });

  it('returns an empty list for undefined/empty input', () => {
    expect(parseCidrList(undefined).cidrs).toEqual([]);
    expect(parseCidrList('').cidrs).toEqual([]);
  });
});

describe('isIpAllowed', () => {
  const cidrs = parseCidrList('185.213.2.0/24').cidrs;

  it('matches inside the range and rejects outside it', () => {
    expect(isIpAllowed('185.213.2.0', cidrs)).toBe(true);
    expect(isIpAllowed('185.213.2.255', cidrs)).toBe(true);
    expect(isIpAllowed('185.213.3.1', cidrs)).toBe(false);
    expect(isIpAllowed('185.213.1.255', cidrs)).toBe(false);
  });

  it('is not fooled by addresses that merely share a text prefix', () => {
    // The previous implementation used `startsWith('185.213.2.')`; these are the
    // cases where naive string matching diverges from real CIDR semantics.
    expect(isIpAllowed('185.213.20.1', cidrs)).toBe(false);
    expect(isIpAllowed('185.213.2.7.evil.com', cidrs)).toBe(false);
  });

  it('matches through an IPv4-mapped IPv6 peer address', () => {
    expect(isIpAllowed('::ffff:185.213.2.7', cidrs)).toBe(true);
  });

  it('never matches on an empty allow-list or missing address', () => {
    expect(isIpAllowed('185.213.2.7', [])).toBe(false);
    expect(isIpAllowed(undefined, cidrs)).toBe(false);
  });
});
