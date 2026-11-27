// IP addresses and CIDR prefixes. A thin layer over ipaddr.js
// (https://github.com/whitequark/ipaddr.js): the library parses, formats and
// matches; this module fixes the rules we rely on (strict input, IPv4-mapped
// → IPv4, which ranges count as local) and keeps the library behind one small
// interface, so the rest of the code never imports it directly.

import ipaddr from 'ipaddr.js';

export type Ip = ipaddr.IPv4 | ipaddr.IPv6;

export interface Cidr {
  network: Ip; // host bits cleared
  prefixLength: number;
}

/**
 * Parses an IP the way browsers report it: trims, strips [brackets], accepts
 * any hex case, and turns IPv4-mapped IPv6 (::ffff:a.b.c.d) into plain IPv4 —
 * it is the same server. Returns null for anything that is not an address.
 */
export function parseIp(input: string): Ip | null {
  let text = input.trim();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);

  const valid = text.includes(':')
    ? // ipaddr accepts zone ids ("fe80::1%eth0"); a public server has none.
      ipaddr.IPv6.isValid(text) && !text.includes('%')
    : // ipaddr.isValid also accepts legacy forms like "0x7f.1" or "010.0.0.1";
      // browsers and RIPEstat only ever send four decimal parts.
      ipaddr.IPv4.isValidFourPartDecimal(text);
  if (!valid) return null;

  return ipaddr.process(text);
}

/** "a.b.c.d/n" or "x::y/n". Host bits are cleared: 1.2.3.4/24 → 1.2.3.0/24. */
export function parseCidr(input: string): Cidr | null {
  const text = input.trim();

  if (text.includes(':')) {
    if (!ipaddr.IPv6.isValidCIDR(text) || text.includes('%')) return null;
    const [, prefixLength] = ipaddr.IPv6.parseCIDR(text);
    return { network: ipaddr.IPv6.networkAddressFromCIDR(text), prefixLength };
  }

  if (!ipaddr.IPv4.isValidCIDRFourPartDecimal(text)) return null;
  const [, prefixLength] = ipaddr.IPv4.parseCIDR(text);
  return { network: ipaddr.IPv4.networkAddressFromCIDR(text), prefixLength };
}

/**
 * Canonical text form, used as cache key. IPv6 follows RFC 5952: lowercase,
 * no leading zeros, the longest run of zero groups becomes "::".
 */
export function formatIp(ip: Ip): string {
  // instanceof, not kind(): TypeScript narrows the union only on the former.
  return ip instanceof ipaddr.IPv6 ? ip.toRFC5952String() : ip.toString();
}

export function formatCidr(cidr: Cidr): string {
  return `${formatIp(cidr.network)}/${cidr.prefixLength}`;
}

/** parseIp + formatIp: one spelling per address, or null. */
export function normalizeIp(input: string): string | null {
  const ip = parseIp(input);
  return ip === null ? null : formatIp(ip);
}

/** Every prefix that contains `ip`, longest first: /32 … /0 (IPv6: /128 … /0). */
export function coveringPrefixes(ip: Ip): string[] {
  const address = formatIp(ip);
  const prefixes: string[] = [];
  for (let length = ip.kind() === 'ipv4' ? 32 : 128; length >= 0; length--) {
    const cidr = parseCidr(`${address}/${length}`); // clears the host bits
    if (cidr !== null) prefixes.push(formatCidr(cidr));
  }
  return prefixes;
}

/** The single-address prefix: a.b.c.d/32 or x::y/128. */
export function hostPrefix(ip: Ip): string {
  return `${formatIp(ip)}/${ip.kind() === 'ipv4' ? 32 : 128}`;
}

export function cidrContains(cidr: Cidr, ip: Ip): boolean {
  // match() throws when IPv4 is compared with IPv6, so check the kind first.
  return ip.kind() === cidr.network.kind() && ip.match(cidr.network, cidr.prefixLength);
}

/**
 * Named ipaddr.js ranges that never identify a public server: no lookup,
 * category `local`. RFC 1918 private, loopback, link-local (169.254/16,
 * fe80::/10), carrier-grade NAT (100.64/10), IPv6 unique local (fc00::/7).
 */
const LOCAL_RANGES: ReadonlySet<string> = new Set([
  'private',
  'loopback',
  'linkLocal',
  'carrierGradeNat',
  'uniqueLocal',
]);

export function isPrivate(ip: Ip): boolean {
  return LOCAL_RANGES.has(ip.range());
}
