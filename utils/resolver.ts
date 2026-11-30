// Fills the caches for server IPs: memory and storage.local first, RIPEstat
// only on a miss.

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
  withoutErrors,
  type Caches,
} from './cache.ts';
import { CACHE } from './config.ts';
import { shareInFlight } from './in-flight.ts';
import { hostPrefix, isPrivate, parseIp, type Ip } from './ip.ts';
import { fetchGeo, fetchHolder, fetchNetworkInfo, fetchRegistrationCountry, RipestatError } from './ripestat.ts';

const STORAGE_KEYS = { prefix: 'prefixCache', geo: 'geoCache', asn: 'asnCache' } as const;

let cachesPromise: Promise<Caches> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<void>>();

/** Once per background lifetime. */
function loadCaches(): Promise<Caches> {
  cachesPromise ??= browser.storage.local.get(Object.values(STORAGE_KEYS)).then((items) => ({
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
  Object.assign(caches, { prefix: prune(caches.prefix, now), geo: prune(caches.geo, now), asn: prune(caches.asn, now) });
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

/** Called whenever new answers (or failures) arrived. */
export const onResolved = (listener: () => void) => listeners.add(listener);
const notify = () => listeners.forEach((listener) => listener());

/** Async only to load the caches, so callers do all their waiting first. */
export async function ipInfoLookup(): Promise<(ip: string) => IpInfo> {
  const caches = await loadCaches();
  const now = Date.now();
  return (ip) => cachedIpInfo(caches, ip, now);
}

export async function retryFailed(ips: Iterable<string>): Promise<void> {
  const caches = await loadCaches();
  Object.assign(caches, {
    prefix: withoutErrors(caches.prefix),
    geo: withoutErrors(caches.geo),
    asn: withoutErrors(caches.asn),
  });
  await Promise.all(Array.from(ips, resolve));
}

export async function clearCaches(): Promise<void> {
  Object.assign(await loadCaches(), { prefix: {}, geo: {}, asn: {} });
  await browser.storage.local.remove(Object.values(STORAGE_KEYS));
  notify();
}

/** Cheap when the caches can already answer; otherwise asks RIPEstat. */
export const resolve = (ip: string) => shareInFlight(inFlight, ip, () => resolveIp(ip));

async function resolveIp(ip: string): Promise<void> {
  const parsed = parseIp(ip);
  if (parsed === null || isPrivate(parsed)) return;

  const caches = await loadCaches();
  const prefix = await resolvePrefix(caches, ip, parsed);
  const others: boolean[] =
    prefix.originAsns.length > 0
      ? await Promise.all([resolveGeo(caches, ip, parsed), ...prefix.originAsns.map((asn) => resolveAsn(caches, asn))])
      : [];

  if (prefix.fetched || others.includes(true)) {
    scheduleSave();
    notify();
  }
}

async function resolvePrefix(caches: Caches, ip: string, parsed: Ip): Promise<{ originAsns: number[]; fetched: boolean }> {
  const cached = lookupPrefix(caches.prefix, parsed, Date.now());
  if (cached.kind === 'hit') return { originAsns: cached.entry.originAsns, fetched: false };
  if (cached.kind === 'failed') return { originAsns: [], fetched: false };

  try {
    const info = await fetchNetworkInfo(ip);
    caches.prefix[info.prefix ?? hostPrefix(parsed)] = { status: 'ok', fetchedAt: Date.now(), originAsns: info.originAsns };
    return { originAsns: info.originAsns, fetched: true };
  } catch (error) {
    report(error);
    // No prefix known: the failure is recorded for this address only.
    caches.prefix[hostPrefix(parsed)] = { status: 'error', fetchedAt: Date.now(), originAsns: [] };
    return { originAsns: [], fetched: true };
  }
}

/** true if it fetched. */
async function resolveGeo(caches: Caches, ip: string, parsed: Ip): Promise<boolean> {
  if (lookupPrefix(caches.geo, parsed, Date.now()).kind !== 'miss') return false;
  try {
    const geo = await fetchGeo(ip);
    caches.geo[geo.prefix] = { status: 'ok', fetchedAt: Date.now(), country: geo.country };
  } catch (error) {
    report(error);
    caches.geo[hostPrefix(parsed)] = { status: 'error', fetchedAt: Date.now(), country: null };
  }
  return true;
}

/** true if it fetched. */
async function resolveAsn(caches: Caches, asn: number): Promise<boolean> {
  if (lookupAsn(caches.asn, asn, Date.now()).kind !== 'miss') return false;
  try {
    const [holder, regCountry] = await Promise.all([fetchHolder(asn), fetchRegistrationCountry(asn)]);
    caches.asn[String(asn)] = { status: 'ok', fetchedAt: Date.now(), holder, regCountry };
  } catch (error) {
    report(error);
    caches.asn[String(asn)] = { status: 'error', fetchedAt: Date.now(), holder: null, regCountry: null };
  }
  return true;
}

/** RIPEstat failures are expected (fog); anything else is a bug. */
function report(error: unknown): void {
  if (error instanceof RipestatError) console.debug('Sovereignty Meter: RIPEstat', error.kind, error.message);
  else console.error('Sovereignty Meter:', error);
}
