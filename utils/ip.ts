// A thin layer over ipaddr.js; nothing else imports the library.

import ipaddr from 'ipaddr.js';

export type Ip = ipaddr.IPv4 | ipaddr.IPv6;

export interface Cidr {
  network: Ip; // host bits cleared
  prefixLength: number;
}

const LOCAL_RANGES: ReadonlySet<string> = new Set([
  'private', // RFC 1918
  'loopback',
  'linkLocal',
  'carrierGradeNat',
  'uniqueLocal', // fc00::/7
]);

const bitsOf = (ip: Ip) => (ip.kind() === 'ipv4' ? 32 : 128);

/** Strips [brackets]; IPv4-mapped IPv6 becomes plain IPv4 (same server). */
export function parseIp(input: string): Ip | null {
  const text = input.trim().replace(/^\[(.*)\]$/, '$1');
  const valid = text.includes(':')
    ? ipaddr.IPv6.isValid(text) && !text.includes('%') // no zone ids
    : ipaddr.IPv4.isValidFourPartDecimal(text); // isValid would accept "0x7f.1"
  return valid ? ipaddr.process(text) : null;
}

/** Host bits are cleared: 1.2.3.4/24 → 1.2.3.0/24. */
export function parseCidr(input: string): Cidr | null {
  const text = input.trim();
  if (text.includes(':')) {
    if (!ipaddr.IPv6.isValidCIDR(text) || text.includes('%')) return null;
    return { network: ipaddr.IPv6.networkAddressFromCIDR(text), prefixLength: ipaddr.IPv6.parseCIDR(text)[1] };
  }
  if (!ipaddr.IPv4.isValidCIDRFourPartDecimal(text)) return null;
  return { network: ipaddr.IPv4.networkAddressFromCIDR(text), prefixLength: ipaddr.IPv4.parseCIDR(text)[1] };
}

/** Canonical form (RFC 5952 for IPv6), used as cache key. */
export function formatIp(ip: Ip): string {
  // instanceof, not kind(): TypeScript narrows only on instanceof.
  return ip instanceof ipaddr.IPv6 ? ip.toRFC5952String() : ip.toString();
}

export const formatCidr = (cidr: Cidr) => `${formatIp(cidr.network)}/${cidr.prefixLength}`;

export function normalizeIp(input: string): string | null {
  const ip = parseIp(input);
  return ip === null ? null : formatIp(ip);
}

/** Every prefix containing `ip`, longest first: /32 … /0 (IPv6 /128 … /0). */
export function coveringPrefixes(ip: Ip): string[] {
  const bits = bitsOf(ip);
  const address = formatIp(ip);
  return Array.from({ length: bits + 1 }, (_, i) => parseCidr(`${address}/${bits - i}`))
    .filter((cidr) => cidr !== null)
    .map(formatCidr);
}

export const hostPrefix = (ip: Ip) => `${formatIp(ip)}/${bitsOf(ip)}`;

export function cidrContains(cidr: Cidr, ip: Ip): boolean {
  // match() throws across IP versions.
  return ip.kind() === cidr.network.kind() && ip.match(cidr.network, cidr.prefixLength);
}

export const isPrivate = (ip: Ip) => LOCAL_RANGES.has(ip.range());
