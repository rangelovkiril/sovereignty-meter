// RIPEstat client: the only external service. Sends only IPs and ASNs.
// https://stat.ripe.net/docs/data-api/
//
// Rules (CLAUDE.md): every request carries `sourceapp`; at most 4 requests in
// flight (RIPEstat allows 8 per IP); identical requests in flight are shared;
// timeout and backoff on errors; every response is validated before use.

import { cidrContains, formatCidr, parseCidr, parseIp } from './ip.ts';

const BASE_URL = 'https://stat.ripe.net/data';
const SOURCEAPP = 'sovereignty-meter';
const MAX_CONCURRENT = 4;
const TIMEOUT_MS = 8000;
const MAX_RETRIES = 2; // on 429 and 5xx, after 1 s and 2 s
const BACKOFF_MS = 1000;

// --- Results ----------------------------------------------------------------

export interface NetworkInfo {
  /** Announced BGP prefix (canonical CIDR), or null if nobody announces it. */
  prefix: string | null;
  originAsns: number[];
}

export interface Geo {
  /** ISO country code, or null if MaxMind doesn't know ("?" or no data). */
  country: string | null;
  /** The sub-prefix this answer applies to: the cache key for location. */
  prefix: string;
}

export type RipestatErrorKind = 'http' | 'timeout' | 'network' | 'invalid';

export class RipestatError extends Error {
  readonly kind: RipestatErrorKind;

  constructor(kind: RipestatErrorKind, message: string) {
    super(message);
    this.name = 'RipestatError';
    this.kind = kind;
  }
}

// --- Public calls -------------------------------------------------------------

export async function fetchNetworkInfo(ip: string): Promise<NetworkInfo> {
  return parseNetworkInfo(await getData('network-info', ip));
}

/** Raw holder string, e.g. "CLOUDFLARENET - Cloudflare, Inc." (see holderName). */
export async function fetchHolder(asn: number): Promise<string | null> {
  return parseHolder(await getData('as-overview', `AS${asn}`));
}

/** Country the AS is registered in, per RIR statistics: the jurisdiction. */
export async function fetchRegistrationCountry(asn: number): Promise<string | null> {
  return parseRegistrationCountry(await getData('rir-stats-country', `AS${asn}`));
}

/** Queried per IP: one country plus the sub-prefix it is valid for. */
export async function fetchGeo(ip: string): Promise<Geo> {
  return parseGeo(await getData('maxmind-geo-lite', ip), ip);
}

// --- Transport: dedupe → retry → concurrency limit → fetch --------------------

/**
 * Runs at most `max` tasks at once; the rest wait in FIFO order. A finishing
 * task hands its slot straight to the next waiter, so a newcomer can never
 * slip in between and push the count over `max`.
 */
export function createLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];

  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active < max) {
      active++;
    } else {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next(); // slot passes on, `active` unchanged
      else active--;
    }
  };
}

const limit = createLimiter(MAX_CONCURRENT);

/** Requests in flight by URL: a second caller gets the same promise. */
const inFlight = new Map<string, Promise<Record<string, unknown>>>();

function getData(call: string, resource: string): Promise<Record<string, unknown>> {
  const url = new URL(`${BASE_URL}/${call}/data.json`);
  url.searchParams.set('resource', resource);
  url.searchParams.set('sourceapp', SOURCEAPP);

  const key = url.href;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const request = requestWithRetry(url).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

async function requestWithRetry(url: URL): Promise<Record<string, unknown>> {
  for (let retry = 0; ; retry++) {
    const { status, body } = await limit(() => attempt(url));
    const retryable = status === 429 || status >= 500;
    if (retryable && retry < MAX_RETRIES) {
      // Wait outside the limiter, so other requests can use the slot.
      await sleep(BACKOFF_MS * 2 ** retry);
      continue;
    }
    if (status !== 200) throw new RipestatError('http', `HTTP ${status} for ${url.pathname}`);
    return unwrap(body);
  }
}

/** One HTTP request. The timeout covers reading the body too. */
async function attempt(url: URL): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    // Error pages may not be JSON; the status code is all we need from them.
    if (!response.ok) return { status: response.status, body: null };
    const body: unknown = await response.json();
    return { status: response.status, body };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new RipestatError('timeout', `no answer within ${TIMEOUT_MS} ms`);
    }
    if (error instanceof SyntaxError) {
      throw new RipestatError('invalid', 'response is not JSON');
    }
    throw new RipestatError('network', error instanceof Error ? error.message : String(error));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- Validation: everything is `unknown` until checked ------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(what: string): RipestatError {
  return new RipestatError('invalid', `unexpected ${what} response`);
}

/** Every RIPEstat answer is wrapped: { status: "ok", data: {...}, ... }. */
export function unwrap(body: unknown): Record<string, unknown> {
  if (!isRecord(body) || body.status !== 'ok' || !isRecord(body.data)) {
    throw invalid('RIPEstat');
  }
  return body.data;
}

/** ASNs come as strings ("13335"); accept numbers too, within 32-bit range. */
function parseAsn(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^[0-9]{1,10}$/.test(text)) return null;
  const asn = Number(text);
  return asn >= 1 && asn <= 0xffffffff ? asn : null;
}

/** Validates a CIDR from a response and returns its canonical form. */
function canonicalCidr(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cidr = parseCidr(value);
  return cidr === null ? null : formatCidr(cidr);
}

export function parseNetworkInfo(data: Record<string, unknown>): NetworkInfo {
  const { asns, prefix } = data;
  if (!Array.isArray(asns) || typeof prefix !== 'string') throw invalid('network-info');
  // Not announced by anyone: { asns: [], prefix: "" }.
  if (prefix === '') return { prefix: null, originAsns: [] };

  const canonical = canonicalCidr(prefix);
  const originAsns = asns.map(parseAsn);
  if (canonical === null || originAsns.some((asn) => asn === null)) {
    throw invalid('network-info');
  }
  return { prefix: canonical, originAsns: originAsns.filter((asn) => asn !== null) };
}

export function parseHolder(data: Record<string, unknown>): string | null {
  const { holder } = data;
  if (holder === null || holder === '') return null; // unallocated ASNs give ""
  if (typeof holder !== 'string') throw invalid('as-overview');
  return holder;
}

export function parseRegistrationCountry(data: Record<string, unknown>): string | null {
  const { located_resources: located } = data;
  if (!Array.isArray(located)) throw invalid('rir-stats-country');
  const [first] = located; // one entry per ASN; none if unregistered
  if (first === undefined) return null;
  if (!isRecord(first) || typeof first.location !== 'string') throw invalid('rir-stats-country');
  return first.location === '' ? null : first.location;
}

export function parseGeo(data: Record<string, unknown>, ip: string): Geo {
  const parsedIp = parseIp(ip);
  if (parsedIp === null) throw new RipestatError('invalid', `not an IP: ${ip}`);
  // No geo data at all: remember that for this one address.
  const hostPrefix = formatCidr({
    network: parsedIp,
    prefixLength: parsedIp.kind() === 'ipv4' ? 32 : 128,
  });

  const { located_resources: located } = data;
  if (!Array.isArray(located)) throw invalid('maxmind-geo-lite');
  const [first] = located; // we query one IP, so at most one entry
  if (first === undefined) return { country: null, prefix: hostPrefix };
  if (!isRecord(first) || !Array.isArray(first.locations)) throw invalid('maxmind-geo-lite');

  // For a single IP there is normally one location; take the best covered.
  let best: { country: string; prefixes: unknown[]; covered: number } | null = null;
  for (const location of first.locations) {
    if (!isRecord(location)) throw invalid('maxmind-geo-lite');
    const { country, resources, covered_percentage: covered } = location;
    if (typeof country !== 'string' || !Array.isArray(resources) || typeof covered !== 'number') {
      throw invalid('maxmind-geo-lite');
    }
    if (best === null || covered > best.covered) best = { country, prefixes: resources, covered };
  }
  if (best === null) return { country: null, prefix: hostPrefix };

  // The sub-prefix that contains our IP; fall back to the address itself.
  let prefix = hostPrefix;
  for (const candidate of best.prefixes) {
    const cidr = typeof candidate === 'string' ? parseCidr(candidate) : null;
    if (cidr !== null && cidrContains(cidr, parsedIp)) {
      prefix = formatCidr(cidr);
      break;
    }
  }

  const country = best.country === '?' || best.country === '' ? null : best.country;
  return { country, prefix };
}
