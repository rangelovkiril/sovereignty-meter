import ipaddr from 'ipaddr.js';

export type Ip = ipaddr.IPv4 | ipaddr.IPv6;

export interface Cidr {
  network: Ip;
  prefixLength: number;
}

const LOCAL_RANGES: ReadonlySet<string> = new Set(['private', 'loopback', 'linkLocal', 'carrierGradeNat', 'uniqueLocal']);

const bitsOf = (ip: Ip) => (ip.kind() === 'ipv4' ? 32 : 128);

export function parseIp(text: string): Ip | null {
  if (!ipaddr.IPv4.isValidFourPartDecimal(text) && !ipaddr.IPv6.isValid(text)) return null;
  const ip = ipaddr.process(text); // IPv4-mapped IPv6 becomes IPv4: the same server
  return ip instanceof ipaddr.IPv6 && ip.zoneId ? null : ip;
}

/** The prefix of the given length that contains `ip`, host bits cleared. */
export function networkOf(ip: Ip, prefixLength: number): Cidr {
  const bytes = ip.toByteArray().map((byte, index) => {
    const kept = Math.min(8, Math.max(0, prefixLength - index * 8));
    return byte & (0xff00 >> kept);
  });
  return { network: ipaddr.fromByteArray(bytes), prefixLength };
}

export function parseCidr(text: string): Cidr | null {
  if (!ipaddr.isValidCIDR(text)) return null;
  const [ip, prefixLength] = ipaddr.parseCIDR(text);
  return networkOf(ip, prefixLength);
}

export function formatIp(ip: Ip): string {
  return ip instanceof ipaddr.IPv6 ? ip.toRFC5952String() : ip.toString();
}

export const formatCidr = ({ network, prefixLength }: Cidr) => `${formatIp(network)}/${prefixLength}`;

export function normalizeIp(text: string): string | null {
  const ip = parseIp(text);
  return ip && formatIp(ip);
}

/** Longest first: /32 … /0, or /128 … /0. */
export function coveringPrefixes(ip: Ip): Cidr[] {
  const bits = bitsOf(ip);
  return Array.from({ length: bits + 1 }, (_, index) => networkOf(ip, bits - index));
}

export const hostPrefix = (ip: Ip) => networkOf(ip, bitsOf(ip));

export function cidrContains({ network, prefixLength }: Cidr, ip: Ip): boolean {
  return ip.kind() === network.kind() && ip.match(network, prefixLength); // match() throws across versions
}

export const isPrivate = (ip: Ip) => LOCAL_RANGES.has(ip.range());
