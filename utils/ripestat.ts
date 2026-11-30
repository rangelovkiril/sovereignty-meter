// RIPEstat client, the only external service. Sends only IPs and ASNs.
// https://stat.ripe.net/docs/data-api/

import { RIPESTAT } from './config.ts';
import { isRecord } from './guards.ts';
import { shareInFlight } from './in-flight.ts';
import { cidrContains, formatCidr, hostPrefix, parseCidr, parseIp } from './ip.ts';

const BASE_URL = 'https://stat.ripe.net/data';
const SOURCEAPP = 'sovereignty-meter';

export interface NetworkInfo {
  prefix: string | null; // null: announced by nobody
  originAsns: number[];
}

export interface Geo {
  country: string | null;
  prefix: string; // the sub-prefix the answer applies to
}

export class RipestatError extends Error {
  readonly kind: 'http' | 'timeout' | 'network' | 'invalid';

  constructor(kind: RipestatError['kind'], message: string) {
    super(message);
    this.name = 'RipestatError';
    this.kind = kind;
  }
}

export const fetchNetworkInfo = async (ip: string) => parseNetworkInfo(await getData('network-info', ip));
export const fetchHolder = async (asn: number) => parseHolder(await getData('as-overview', `AS${asn}`));
export const fetchRegistrationCountry = async (asn: number) =>
  parseRegistrationCountry(await getData('rir-stats-country', `AS${asn}`));
export const fetchGeo = async (ip: string) => parseGeo(await getData('maxmind-geo-lite', ip), ip);

/**
 * Runs at most `max` tasks at once, the rest in FIFO order. A finishing task
 * hands its slot straight to the next waiter, so no newcomer can slip in.
 */
export function createLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];

  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active < max) {
      active++;
    } else {
      const { promise, resolve } = Promise.withResolvers<void>();
      waiting.push(resolve);
      await promise;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

const limit = createLimiter(RIPESTAT.maxConcurrent);
const inFlight = new Map<string, Promise<Record<string, unknown>>>();

function getData(call: string, resource: string): Promise<Record<string, unknown>> {
  const url = new URL(`${BASE_URL}/${call}/data.json`);
  url.searchParams.set('resource', resource);
  url.searchParams.set('sourceapp', SOURCEAPP);
  return shareInFlight(inFlight, url.href, () => requestWithRetry(url));
}

async function requestWithRetry(url: URL, retry = 0): Promise<Record<string, unknown>> {
  const { status, body } = await limit(() => attempt(url));
  if ((status === 429 || status >= 500) && retry < RIPESTAT.maxRetries) {
    // Back off outside the limiter, so others can use the slot.
    await sleep(RIPESTAT.backoffMs * 2 ** retry);
    return requestWithRetry(url, retry + 1);
  }
  if (status !== 200) throw new RipestatError('http', `HTTP ${status} for ${url.pathname}`);
  return unwrap(body);
}

/** The timeout covers reading the body too. */
async function attempt(url: URL): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(RIPESTAT.timeoutMs) });
    if (!response.ok) return { status: response.status, body: null }; // error pages may not be JSON
    const body: unknown = await response.json();
    return { status: response.status, body };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new RipestatError('timeout', `no answer within ${RIPESTAT.timeoutMs} ms`);
    }
    if (error instanceof SyntaxError) throw new RipestatError('invalid', 'response is not JSON');
    throw new RipestatError('network', error instanceof Error ? error.message : String(error));
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const invalid = (what: string) => new RipestatError('invalid', `unexpected ${what} response`);

/** Every answer is wrapped: { status: "ok", data: {...} }. */
export function unwrap(body: unknown): Record<string, unknown> {
  if (!isRecord(body) || body.status !== 'ok' || !isRecord(body.data)) throw invalid('RIPEstat');
  return body.data;
}

/** ASNs come as strings ("13335"). */
function parseAsn(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^[0-9]{1,10}$/.test(text)) return null;
  const asn = Number(text);
  return asn >= 1 && asn <= 0xffffffff ? asn : null;
}

export function parseNetworkInfo(data: Record<string, unknown>): NetworkInfo {
  const { asns, prefix } = data;
  if (!Array.isArray(asns) || typeof prefix !== 'string') throw invalid('network-info');
  if (prefix === '') return { prefix: null, originAsns: [] };

  const cidr = parseCidr(prefix);
  const originAsns = asns.map(parseAsn);
  if (cidr === null || originAsns.includes(null)) throw invalid('network-info');
  return { prefix: formatCidr(cidr), originAsns: originAsns.filter((asn) => asn !== null) };
}

export function parseHolder(data: Record<string, unknown>): string | null {
  const { holder } = data;
  if (holder === null || holder === '') return null; // unallocated
  if (typeof holder !== 'string') throw invalid('as-overview');
  return holder;
}

export function parseRegistrationCountry(data: Record<string, unknown>): string | null {
  const { located_resources: located } = data;
  if (!Array.isArray(located)) throw invalid('rir-stats-country');
  const [first]: unknown[] = located;
  if (first === undefined) return null;
  if (!isRecord(first) || typeof first.location !== 'string') throw invalid('rir-stats-country');
  return first.location || null;
}

interface Location {
  country: string;
  prefixes: unknown[];
  covered: number;
}

function parseLocation(value: unknown): Location {
  if (!isRecord(value)) throw invalid('maxmind-geo-lite');
  const { country, resources, covered_percentage: covered } = value;
  if (typeof country !== 'string' || !Array.isArray(resources) || typeof covered !== 'number') {
    throw invalid('maxmind-geo-lite');
  }
  return { country, prefixes: resources, covered };
}

export function parseGeo(data: Record<string, unknown>, ip: string): Geo {
  const parsedIp = parseIp(ip);
  if (parsedIp === null) throw new RipestatError('invalid', `not an IP: ${ip}`);
  const ownPrefix = hostPrefix(parsedIp); // no data: remember it for this address

  const { located_resources: located } = data;
  if (!Array.isArray(located)) throw invalid('maxmind-geo-lite');
  const [first]: unknown[] = located;
  if (first === undefined) return { country: null, prefix: ownPrefix };
  if (!isRecord(first) || !Array.isArray(first.locations)) throw invalid('maxmind-geo-lite');

  const [best] = first.locations.map(parseLocation).toSorted((a, b) => b.covered - a.covered);
  if (best === undefined) return { country: null, prefix: ownPrefix };

  const containing = best.prefixes
    .map((candidate) => (typeof candidate === 'string' ? parseCidr(candidate) : null))
    .find((cidr) => cidr !== null && cidrContains(cidr, parsedIp));
  return {
    country: best.country === '?' || best.country === '' ? null : best.country,
    prefix: containing ? formatCidr(containing) : ownPrefix,
  };
}
