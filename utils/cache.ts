// Local cache of RIPEstat answers. Pure functions over plain objects; `now` is
// a parameter so tests control time.

import type { AsnInfo, IpInfo } from './aggregate.ts';
import { CACHE } from './config.ts';
import { isRecord, isStringOrNull } from './guards.ts';
import { coveringPrefixes, isPrivate, parseIp, type Ip } from './ip.ts';

export interface CacheEntry {
  fetchedAt: number;
  status: 'ok' | 'error';
}

/** network-info, keyed by BGP prefix. */
export interface PrefixEntry extends CacheEntry {
  originAsns: number[];
}

/** maxmind-geo-lite, keyed by MaxMind sub-prefix. */
export interface GeoEntry extends CacheEntry {
  country: string | null;
}

/** as-overview + rir-stats-country, keyed by ASN. */
export interface AsnEntry extends CacheEntry {
  holder: string | null;
  regCountry: string | null;
}

export interface Caches {
  prefix: Record<string, PrefixEntry>;
  geo: Record<string, GeoEntry>;
  asn: Record<string, AsnEntry>;
}

export type Lookup<T> =
  | { kind: 'hit'; key: string; entry: T }
  | { kind: 'failed' } // recent failure: don't ask again yet
  | { kind: 'miss' };

export function isFresh(entry: CacheEntry, now: number): boolean {
  return now - entry.fetchedAt < (entry.status === 'ok' ? CACHE.okTtlMs : CACHE.errorTtlMs);
}

/**
 * Longest-prefix match by key lookup (keys are canonical CIDRs). A fresh
 * answer beats a fresh failure, even a more specific one.
 */
export function lookupPrefix<T extends CacheEntry>(
  cache: Readonly<Record<string, T>>,
  ip: Ip,
  now: number,
): Lookup<T> {
  const fresh = coveringPrefixes(ip).flatMap((key) => {
    const entry = cache[key];
    return entry !== undefined && isFresh(entry, now) ? [{ key, entry }] : [];
  });
  const hit = fresh.find(({ entry }) => entry.status === 'ok');
  if (hit !== undefined) return { kind: 'hit', ...hit };
  return fresh.length > 0 ? { kind: 'failed' } : { kind: 'miss' };
}

export function lookupAsn(cache: Readonly<Record<string, AsnEntry>>, asn: number, now: number): Lookup<AsnEntry> {
  const key = String(asn);
  const entry = cache[key];
  if (entry === undefined || !isFresh(entry, now)) return { kind: 'miss' };
  return entry.status === 'ok' ? { kind: 'hit', key, entry } : { kind: 'failed' };
}

/** Fresh entries only, at most `max`, newest kept. */
export function prune<T extends CacheEntry>(
  cache: Readonly<Record<string, T>>,
  now: number,
  max: number = CACHE.maxEntries,
): Record<string, T> {
  const kept = Object.entries(cache)
    .filter(([, entry]) => isFresh(entry, now))
    .toSorted(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
    .slice(0, max);
  return Object.fromEntries(kept);
}

/** For "retry": forget the failures so they are asked again. */
export function withoutErrors<T extends CacheEntry>(cache: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(cache).filter(([, entry]) => entry.status === 'ok'));
}

/**
 * What the caches know about an IP, without the network. A failed prefix or
 * ASN lookup means an outage (fog); a failed location only blanks that field.
 */
export function cachedIpInfo(caches: Caches, ip: string, now: number): IpInfo {
  const parsed = parseIp(ip);
  if (parsed === null) return { status: 'failed' };
  if (isPrivate(parsed)) return { status: 'local' };

  const prefix = lookupPrefix(caches.prefix, parsed, now);
  if (prefix.kind !== 'hit') return { status: prefix.kind === 'miss' ? 'pending' : 'failed' };
  // Announced by nobody: an answer, just no jurisdiction.
  if (prefix.entry.originAsns.length === 0) return { status: 'resolved', asns: [], locationCountry: null };

  const geo = lookupPrefix(caches.geo, parsed, now);
  const asns = prefix.entry.originAsns.map((asn) => ({ asn, found: lookupAsn(caches.asn, asn, now) }));
  if (geo.kind === 'miss' || asns.some(({ found }) => found.kind === 'miss')) return { status: 'pending' };
  if (asns.some(({ found }) => found.kind === 'failed')) return { status: 'failed' };

  return {
    status: 'resolved',
    asns: asns.flatMap(({ asn, found }): AsnInfo[] =>
      found.kind === 'hit' ? [{ asn, holder: found.entry.holder, regCountry: found.entry.regCountry }] : [],
    ),
    locationCountry: geo.kind === 'hit' ? geo.entry.country : null,
  };
}

// Reading back from storage.local: our own data, but an older version may have
// stored another shape. Invalid entries are dropped and simply re-fetched.

function isBaseEntry(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && typeof value.fetchedAt === 'number' && (value.status === 'ok' || value.status === 'error');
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

export function readCache<T>(value: unknown, isEntry: (entry: unknown) => entry is T): Record<string, T> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((pair): pair is [string, T] => isEntry(pair[1])),
  );
}
