// Local cache of RIPEstat answers, so most IPs never reach the API.
// Pure functions over plain objects (JSON-serializable, as they live in
// storage.local); loading and saving happen elsewhere. `now` is a parameter,
// so time is easy to control in tests.

import type { AsnInfo, IpInfo } from './aggregate.ts';
import { isRecord, isStringOrNull } from './guards.ts';
import { coveringPrefixes, isPrivate, parseIp, type Ip } from './ip.ts';

export const OK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const ERROR_TTL_MS = 10 * 60 * 1000; // 10 minutes: negative cache
export const MAX_ENTRIES = 5000; // per cache

export interface CacheEntry {
  fetchedAt: number; // Date.now() when the answer arrived
  status: 'ok' | 'error';
}

/** network-info, keyed by the announced BGP prefix. */
export interface PrefixEntry extends CacheEntry {
  originAsns: number[];
}

/** maxmind-geo-lite, keyed by the MaxMind sub-prefix. */
export interface GeoEntry extends CacheEntry {
  country: string | null;
}

/** as-overview + rir-stats-country, keyed by the ASN as a string. */
export interface AsnEntry extends CacheEntry {
  holder: string | null;
  regCountry: string | null;
}

export type Lookup<T> =
  | { kind: 'hit'; key: string; entry: T }
  | { kind: 'failed' } // a recent lookup failed: don't ask again yet
  | { kind: 'miss' }; // nothing usable: ask RIPEstat

export function isFresh(entry: CacheEntry, now: number): boolean {
  const ttl = entry.status === 'ok' ? OK_TTL_MS : ERROR_TTL_MS;
  return now - entry.fetchedAt < ttl;
}

/**
 * Longest-prefix match: try every prefix containing the IP, longest first, as
 * a key. Keys are canonical CIDRs, so this is at most 33 (IPv4) or 129 (IPv6)
 * lookups, however big the cache. A fresh answer wins over a fresh failure,
 * even a more specific one (the failure may predate the answer).
 */
export function lookupPrefix<T extends CacheEntry>(
  cache: Readonly<Record<string, T>>,
  ip: Ip,
  now: number,
): Lookup<T> {
  let failed = false;
  for (const key of coveringPrefixes(ip)) {
    const entry = cache[key];
    if (entry === undefined || !isFresh(entry, now)) continue;
    if (entry.status === 'ok') return { kind: 'hit', key, entry };
    failed = true;
  }
  return failed ? { kind: 'failed' } : { kind: 'miss' };
}

export function lookupAsn(
  cache: Readonly<Record<string, AsnEntry>>,
  asn: number,
  now: number,
): Lookup<AsnEntry> {
  const key = String(asn);
  const entry = cache[key];
  if (entry === undefined || !isFresh(entry, now)) return { kind: 'miss' };
  return entry.status === 'ok' ? { kind: 'hit', key, entry } : { kind: 'failed' };
}

/**
 * Drops expired entries, then the oldest beyond `max`. Changes `cache` in
 * place; call it before saving.
 */
export function prune<T extends CacheEntry>(
  cache: Record<string, T>,
  now: number,
  max: number = MAX_ENTRIES,
): void {
  for (const [key, entry] of Object.entries(cache)) {
    if (!isFresh(entry, now)) delete cache[key];
  }
  const entries = Object.entries(cache);
  if (entries.length <= max) return;
  entries.sort(([, a], [, b]) => a.fetchedAt - b.fetchedAt);
  for (const [key] of entries.slice(0, entries.length - max)) delete cache[key];
}

/** Drops the failures (negative cache) so they are asked again. In place. */
export function removeErrors<T extends CacheEntry>(cache: Record<string, T>): void {
  for (const [key, entry] of Object.entries(cache)) {
    if (entry.status === 'error') delete cache[key];
  }
}

// --- Everything we know about one IP --------------------------------------------

export interface Caches {
  prefix: Record<string, PrefixEntry>;
  geo: Record<string, GeoEntry>;
  asn: Record<string, AsnEntry>;
}

/**
 * What the caches say about an IP, without touching the network. Pending
 * until the prefix, the location and every origin ASN have an entry. A failed
 * prefix or ASN lookup means the jurisdiction is unknown because of an outage,
 * so the IP is failed (fog, retry); a failed location only blanks that field —
 * location is the secondary axis.
 */
export function cachedIpInfo(caches: Caches, ip: string, now: number): IpInfo {
  const parsed = parseIp(ip);
  if (parsed === null) return { status: 'failed' };
  if (isPrivate(parsed)) return { status: 'local' };

  const prefix = lookupPrefix(caches.prefix, parsed, now);
  if (prefix.kind === 'miss') return { status: 'pending' };
  if (prefix.kind === 'failed') return { status: 'failed' };
  // Announced by nobody: a real answer (not an outage), just no jurisdiction.
  if (prefix.entry.originAsns.length === 0) return { status: 'resolved', asns: [], locationCountry: null };

  const geo = lookupPrefix(caches.geo, parsed, now);
  if (geo.kind === 'miss') return { status: 'pending' };

  const asns: AsnInfo[] = [];
  for (const asn of prefix.entry.originAsns) {
    const found = lookupAsn(caches.asn, asn, now);
    if (found.kind === 'miss') return { status: 'pending' };
    if (found.kind === 'failed') return { status: 'failed' };
    asns.push({ asn, holder: found.entry.holder, regCountry: found.entry.regCountry });
  }
  return { status: 'resolved', asns, locationCountry: geo.kind === 'hit' ? geo.entry.country : null };
}

// --- Reading back from storage.local ---------------------------------------------
// Our own data, but still `unknown`: an older version may have stored another
// shape. Invalid entries are dropped, not fatal — they are just re-fetched.

function isBaseEntry(value: unknown): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    typeof value.fetchedAt === 'number' &&
    (value.status === 'ok' || value.status === 'error')
  );
}

export function isPrefixEntry(value: unknown): value is PrefixEntry {
  return (
    isBaseEntry(value) &&
    Array.isArray(value.originAsns) &&
    value.originAsns.every((asn: unknown) => typeof asn === 'number' && Number.isInteger(asn) && asn > 0)
  );
}

export function isGeoEntry(value: unknown): value is GeoEntry {
  return isBaseEntry(value) && isStringOrNull(value.country);
}

export function isAsnEntry(value: unknown): value is AsnEntry {
  return isBaseEntry(value) && isStringOrNull(value.holder) && isStringOrNull(value.regCountry);
}

/** Keeps the valid entries of a stored cache object. */
export function readCache<T>(value: unknown, isEntry: (entry: unknown) => entry is T): Record<string, T> {
  const cache: Record<string, T> = {};
  if (!isRecord(value)) return cache;
  for (const [key, entry] of Object.entries(value)) {
    if (isEntry(entry)) cache[key] = entry;
  }
  return cache;
}
