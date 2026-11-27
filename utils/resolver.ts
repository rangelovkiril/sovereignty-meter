// Fills the caches for server IPs: from storage.local first, RIPEstat only on
// a miss. The caches live in memory while the background runs and are saved
// to storage.local, debounced and pruned.

import { browser } from 'wxt/browser';

import type { IpInfo } from './aggregate.ts';
import {
  cachedIpInfo,
  isAsnEntry,
  isGeoEntry,
  isPrefixEntry,
  lookupAsn,
  lookupPrefix,
  prune,
  readCache,
  type Caches,
} from './cache.ts';
import { hostPrefix, isPrivate, parseIp, type Ip } from './ip.ts';
import {
  fetchGeo,
  fetchHolder,
  fetchNetworkInfo,
  fetchRegistrationCountry,
  RipestatError,
} from './ripestat.ts';

const SAVE_DELAY_MS = 2000;
const STORAGE_KEYS = { prefix: 'prefixCache', geo: 'geoCache', asn: 'asnCache' } as const;

// --- Caches in memory ↔ storage.local --------------------------------------------

let cachesPromise: Promise<Caches> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Loads the caches once per background lifetime; later calls share it. */
function loadCaches(): Promise<Caches> {
  cachesPromise ??= browser.storage.local
    .get(Object.values(STORAGE_KEYS))
    .then((items) => ({
      prefix: readCache(items[STORAGE_KEYS.prefix], isPrefixEntry),
      geo: readCache(items[STORAGE_KEYS.geo], isGeoEntry),
      asn: readCache(items[STORAGE_KEYS.asn], isAsnEntry),
    }));
  return cachesPromise;
}

function scheduleSave(): void {
  saveTimer ??= setTimeout(() => void save(), SAVE_DELAY_MS);
}

async function save(): Promise<void> {
  saveTimer = undefined;
  const caches = await loadCaches();
  const now = Date.now();
  prune(caches.prefix, now);
  prune(caches.geo, now);
  prune(caches.asn, now);
  try {
    await browser.storage.local.set({
      [STORAGE_KEYS.prefix]: caches.prefix,
      [STORAGE_KEYS.geo]: caches.geo,
      [STORAGE_KEYS.asn]: caches.asn,
    });
  } catch (error) {
    console.error('Sovereignty Meter: saving the cache failed', error);
  }
}

// --- Listeners: told whenever new answers arrived ----------------------------------

const listeners = new Set<() => void>();

export function onResolved(listener: () => void): void {
  listeners.add(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

// --- Resolving ------------------------------------------------------------------

/** What we know right now about each IP, from the caches only. */
export async function ipInfoFor(ips: Iterable<string>): Promise<Map<string, IpInfo>> {
  const caches = await loadCaches();
  const now = Date.now();
  const info = new Map<string, IpInfo>();
  for (const ip of ips) info.set(ip, cachedIpInfo(caches, ip, now));
  return info;
}

/** Resolutions in progress by IP, so a burst of requests asks only once. */
const inFlight = new Map<string, Promise<void>>();

/**
 * Makes sure the caches can answer for `ip` (a normalised address). Cheap
 * when they already can; otherwise asks RIPEstat and records the answer — or
 * the failure, so the next attempt waits for the negative-cache TTL.
 */
export function resolve(ip: string): Promise<void> {
  let pending = inFlight.get(ip);
  if (pending === undefined) {
    pending = resolveIp(ip).finally(() => inFlight.delete(ip));
    inFlight.set(ip, pending);
  }
  return pending;
}

async function resolveIp(ip: string): Promise<void> {
  const parsed = parseIp(ip);
  if (parsed === null || isPrivate(parsed)) return; // local: never looked up

  const caches = await loadCaches();
  const prefix = await resolvePrefix(caches, ip, parsed);
  let fetched = prefix.fetched;

  if (prefix.originAsns.length > 0) {
    // Location and holders don't depend on each other: ask in parallel.
    const results = await Promise.all([
      resolveGeo(caches, ip, parsed),
      ...prefix.originAsns.map((asn) => resolveAsn(caches, asn)),
    ]);
    fetched ||= results.includes(true);
  }

  if (fetched) {
    scheduleSave();
    notify();
  }
}

/**
 * Origin ASNs of the IP's prefix (empty if unknown or unannounced), and
 * whether it had to fetch (the caches changed).
 */
async function resolvePrefix(
  caches: Caches,
  ip: string,
  parsed: Ip,
): Promise<{ originAsns: number[]; fetched: boolean }> {
  const cached = lookupPrefix(caches.prefix, parsed, Date.now());
  if (cached.kind === 'hit') return { originAsns: cached.entry.originAsns, fetched: false };
  if (cached.kind === 'failed') return { originAsns: [], fetched: false };

  try {
    const info = await fetchNetworkInfo(ip);
    // Not announced (prefix null): remember that for this one address.
    const key = info.prefix ?? hostPrefix(parsed);
    caches.prefix[key] = { status: 'ok', fetchedAt: Date.now(), originAsns: info.originAsns };
    return { originAsns: info.originAsns, fetched: true };
  } catch (error) {
    reportUnexpected(error);
    // No prefix known, so the failure is recorded for this address only.
    caches.prefix[hostPrefix(parsed)] = { status: 'error', fetchedAt: Date.now(), originAsns: [] };
    return { originAsns: [], fetched: true };
  }
}

/** Returns true if it fetched (the caches changed). */
async function resolveGeo(caches: Caches, ip: string, parsed: Ip): Promise<boolean> {
  if (lookupPrefix(caches.geo, parsed, Date.now()).kind !== 'miss') return false;
  try {
    const geo = await fetchGeo(ip);
    caches.geo[geo.prefix] = { status: 'ok', fetchedAt: Date.now(), country: geo.country };
  } catch (error) {
    reportUnexpected(error);
    caches.geo[hostPrefix(parsed)] = { status: 'error', fetchedAt: Date.now(), country: null };
  }
  return true;
}

/** Returns true if it fetched (the caches changed). */
async function resolveAsn(caches: Caches, asn: number): Promise<boolean> {
  if (lookupAsn(caches.asn, asn, Date.now()).kind !== 'miss') return false;
  try {
    // Two IPs of the same AS asking at once share these requests (ripestat.ts).
    const [holder, regCountry] = await Promise.all([fetchHolder(asn), fetchRegistrationCountry(asn)]);
    caches.asn[String(asn)] = { status: 'ok', fetchedAt: Date.now(), holder, regCountry };
  } catch (error) {
    reportUnexpected(error);
    caches.asn[String(asn)] = { status: 'error', fetchedAt: Date.now(), holder: null, regCountry: null };
  }
  return true;
}

/** RIPEstat failures are expected (fog state); anything else is a bug. */
function reportUnexpected(error: unknown): void {
  if (!(error instanceof RipestatError)) console.error('Sovereignty Meter:', error);
}
