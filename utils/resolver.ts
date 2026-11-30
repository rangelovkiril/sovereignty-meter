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
  removeErrors,
  type Caches,
} from './cache.ts';
import { CACHE } from './config.ts';
import { hostPrefix, isPrivate, parseIp, type Ip } from './ip.ts';
import {
  fetchGeo,
  fetchHolder,
  fetchNetworkInfo,
  fetchRegistrationCountry,
  RipestatError,
} from './ripestat.ts';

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
  saveTimer ??= setTimeout(() => void save(), CACHE.saveDelayMs);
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

/**
 * A synchronous "what do the caches know about this IP" function. Async only
 * to load the caches, so callers can do all their waiting first.
 */
export async function ipInfoLookup(): Promise<(ip: string) => IpInfo> {
  const caches = await loadCaches();
  const now = Date.now();
  return (ip) => cachedIpInfo(caches, ip, now);
}

/** "Retry" in the fog state: forget recent failures, then ask again. */
export async function retryFailed(ips: Iterable<string>): Promise<void> {
  const caches = await loadCaches();
  removeErrors(caches.prefix);
  removeErrors(caches.geo);
  removeErrors(caches.asn);
  await Promise.all([...ips].map((ip) => resolve(ip)));
}

/** Drops every cached answer, in memory and in storage.local. */
export async function clearCaches(): Promise<void> {
  const caches = await loadCaches();
  // Emptied in place: the same objects are shared by everything holding them.
  for (const cache of [caches.prefix, caches.geo, caches.asn]) {
    for (const key of Object.keys(cache)) delete cache[key];
  }
  await browser.storage.local.remove(Object.values(STORAGE_KEYS));
  notify();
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

/**
 * RIPEstat failures are expected (fog state), so only a debug line with the
 * reason; anything else is a bug.
 */
function reportUnexpected(error: unknown): void {
  if (error instanceof RipestatError) console.debug('Sovereignty Meter: RIPEstat', error.kind, error.message);
  else console.error('Sovereignty Meter:', error);
}
