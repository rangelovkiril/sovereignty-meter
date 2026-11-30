import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  cachedIpInfo,
  isAsnEntry,
  isFresh,
  isGeoEntry,
  isPrefixEntry,
  readCache,
  withoutErrors,
  type Caches,
  lookupAsn,
  lookupPrefix,
  prune,
  type AsnEntry,
  type PrefixEntry,
} from '#/utils/lookup/cache.ts';
import { CACHE } from '#/utils/config.ts';
import { parseIp, type Ip } from '#/utils/network/ip.ts';

const NOW = 1_800_000_000_000;

function ip(text: string): Ip {
  const parsed = parseIp(text);
  assert.ok(parsed);
  return parsed;
}

const ok = (originAsns: number[], age = 0): PrefixEntry => ({ status: 'ok', fetchedAt: NOW - age, originAsns });
const failed = (age = 0): PrefixEntry => ({ status: 'error', fetchedAt: NOW - age, originAsns: [] });

test('freshness: 7 days for answers, 10 minutes for failures', () => {
  assert.ok(isFresh(ok([1], CACHE.okTtlMs - 1), NOW));
  assert.ok(!isFresh(ok([1], CACHE.okTtlMs), NOW));
  assert.ok(isFresh(failed(CACHE.errorTtlMs - 1), NOW));
  assert.ok(!isFresh(failed(CACHE.errorTtlMs), NOW));
});

test('the longest matching prefix wins', () => {
  const cache = { '104.16.0.0/13': ok([13335]), '104.22.0.0/16': ok([64500]) };
  const result = lookupPrefix(cache, ip('104.22.2.1'), NOW);
  assert.deepEqual(result, { kind: 'hit', key: '104.22.0.0/16', entry: ok([64500]) });
  assert.equal(lookupPrefix(cache, ip('104.17.0.1'), NOW).kind, 'hit');
  assert.equal(lookupPrefix(cache, ip('8.8.8.8'), NOW).kind, 'miss');
});

test('expired entries are ignored, a shorter fresh one still matches', () => {
  const cache = { '1.1.1.0/24': ok([1], CACHE.okTtlMs + 1), '1.1.0.0/16': ok([2]) };
  const result = lookupPrefix(cache, ip('1.1.1.1'), NOW);
  assert.equal(result.kind === 'hit' && result.key, '1.1.0.0/16');
});

test('negative cache: a recent failure stops new lookups, then expires', () => {
  const cache = { '9.9.9.9/32': failed(60_000) };
  assert.equal(lookupPrefix(cache, ip('9.9.9.9'), NOW).kind, 'failed');
  assert.equal(lookupPrefix(cache, ip('9.9.9.9'), NOW + CACHE.errorTtlMs).kind, 'miss');
  // The failure is for that one address only.
  assert.equal(lookupPrefix(cache, ip('9.9.9.10'), NOW).kind, 'miss');
});

test('a fresh answer beats a more specific fresh failure', () => {
  const cache = { '9.9.9.9/32': failed(), '9.9.9.0/24': ok([19281]) };
  const result = lookupPrefix(cache, ip('9.9.9.9'), NOW);
  assert.equal(result.kind === 'hit' && result.key, '9.9.9.0/24');
});

test('IPv4 and IPv6 keys never mix', () => {
  const cache = { '0.0.0.0/0': ok([1]) };
  assert.equal(lookupPrefix(cache, ip('2001:db8::1'), NOW).kind, 'miss');
  const v6 = { '2606:4700::/32': ok([13335]) };
  assert.equal(lookupPrefix(v6, ip('2606:4700:4700::1111'), NOW).kind, 'hit');
});

test('ASN cache: hit, failed, miss', () => {
  const entry: AsnEntry = { status: 'ok', fetchedAt: NOW, holder: 'X', regCountry: 'BG' };
  const cache: Record<string, AsnEntry> = {
    '8866': entry,
    '64500': { status: 'error', fetchedAt: NOW, holder: null, regCountry: null },
  };
  assert.deepEqual(lookupAsn(cache, 8866, NOW), { kind: 'hit', key: '8866', entry });
  assert.equal(lookupAsn(cache, 64500, NOW).kind, 'failed');
  assert.equal(lookupAsn(cache, 64500, NOW + CACHE.errorTtlMs).kind, 'miss');
  assert.equal(lookupAsn(cache, 1, NOW).kind, 'miss');
});

test('prune drops expired entries, then the oldest beyond the cap', () => {
  const cache: Record<string, PrefixEntry> = {
    'a/1': ok([1], 3000),
    'b/1': ok([1], 1000),
    'c/1': ok([1], 2000),
    'd/1': failed(CACHE.errorTtlMs), // expired
    'e/1': ok([1], CACHE.okTtlMs), // expired
  };
  assert.deepEqual(Object.keys(prune(cache, NOW, 2)).sort(), ['b/1', 'c/1']);
  assert.equal(Object.keys(cache).length, 5); // input untouched
});

test('prune leaves a small cache alone', () => {
  const cache: Record<string, PrefixEntry> = { 'a/1': ok([1]), 'b/1': ok([2]) };
  assert.deepEqual(Object.keys(prune(cache, NOW, 5)).sort(), ['a/1', 'b/1']);
});

// --- cachedIpInfo ------------------------------------------------------------------

function caches(partial: Partial<Caches>): Caches {
  return { prefix: {}, geo: {}, asn: {}, ...partial };
}

const asnOk = (holder: string, regCountry: string): AsnEntry => ({ status: 'ok', fetchedAt: NOW, holder, regCountry });

test('cachedIpInfo: local addresses are never looked up', () => {
  assert.deepEqual(cachedIpInfo(caches({}), ip('192.168.1.1'), NOW), { status: 'local' });
});

test('cachedIpInfo: pending until prefix, location and every ASN are known', () => {
  const full = caches({
    prefix: { '1.1.1.0/24': ok([13335]) },
    geo: { '1.1.1.0/24': { status: 'ok', fetchedAt: NOW, country: null } },
    asn: { '13335': asnOk('CLOUDFLARENET - Cloudflare, Inc.', 'US') },
  });
  assert.deepEqual(cachedIpInfo(full, ip('1.1.1.1'), NOW), {
    status: 'resolved',
    asns: [{ asn: 13335, holder: 'CLOUDFLARENET - Cloudflare, Inc.', regCountry: 'US' }],
    locationCountry: null,
  });
  assert.equal(cachedIpInfo({ ...full, prefix: {} }, ip('1.1.1.1'), NOW).status, 'pending');
  assert.equal(cachedIpInfo({ ...full, geo: {} }, ip('1.1.1.1'), NOW).status, 'pending');
  assert.equal(cachedIpInfo({ ...full, asn: {} }, ip('1.1.1.1'), NOW).status, 'pending');
});

test('cachedIpInfo: a failed lookup is failed, an unannounced prefix is resolved without ASNs', () => {
  assert.equal(cachedIpInfo(caches({ prefix: { '9.9.9.9/32': failed() } }), ip('9.9.9.9'), NOW).status, 'failed');
  assert.deepEqual(cachedIpInfo(caches({ prefix: { '240.0.0.1/32': ok([]) } }), ip('240.0.0.1'), NOW), {
    status: 'resolved',
    asns: [],
    locationCountry: null,
  });
});

test('cachedIpInfo: a failed location only blanks that field', () => {
  const info = cachedIpInfo(
    caches({
      prefix: { '5.5.5.0/24': ok([24940]) },
      geo: { '5.5.5.5/32': { status: 'error', fetchedAt: NOW, country: null } },
      asn: { '24940': asnOk('HETZNER-AS Hetzner Online GmbH', 'DE') },
    }),
    ip('5.5.5.5'),
    NOW,
  );
  assert.deepEqual(info, {
    status: 'resolved',
    asns: [{ asn: 24940, holder: 'HETZNER-AS Hetzner Online GmbH', regCountry: 'DE' }],
    locationCountry: null,
  });
});

test('cachedIpInfo: a failed ASN lookup fails the IP (jurisdiction lost to an outage)', () => {
  const info = cachedIpInfo(
    caches({
      prefix: { '157.240.0.0/16': ok([32934]) },
      geo: { '157.240.0.0/16': { status: 'ok', fetchedAt: NOW, country: 'BG' } },
      asn: { '32934': { status: 'error', fetchedAt: NOW, holder: null, regCountry: null } },
    }),
    ip('157.240.1.1'),
    NOW,
  );
  assert.deepEqual(info, { status: 'failed' });
});

// --- readCache -----------------------------------------------------------------------

test('readCache keeps valid entries and drops the rest', () => {
  const stored = {
    '1.1.1.0/24': { status: 'ok', fetchedAt: NOW, originAsns: [13335] },
    '2.2.2.0/24': { status: 'maybe', fetchedAt: NOW, originAsns: [1] },
    '3.3.3.0/24': { status: 'ok', fetchedAt: NOW, originAsns: ['13335'] },
    '4.4.4.0/24': { status: 'ok', originAsns: [1] },
  };
  assert.deepEqual(Object.keys(readCache(stored, isPrefixEntry)), ['1.1.1.0/24']);
  assert.deepEqual(readCache(undefined, isPrefixEntry), {});
  assert.deepEqual(readCache([1, 2], isPrefixEntry), {});
});

test('entry guards check each cache shape', () => {
  assert.ok(isGeoEntry({ status: 'ok', fetchedAt: NOW, country: 'DE' }));
  assert.ok(isGeoEntry({ status: 'error', fetchedAt: NOW, country: null }));
  assert.ok(!isGeoEntry({ status: 'ok', fetchedAt: NOW, country: 7 }));
  assert.ok(isAsnEntry({ status: 'ok', fetchedAt: NOW, holder: 'X', regCountry: null }));
  assert.ok(!isAsnEntry({ status: 'ok', fetchedAt: NOW, holder: 'X' }));
});

test('withoutErrors forgets failures and keeps answers', () => {
  const cache: Record<string, PrefixEntry> = { '1.1.1.0/24': ok([13335]), '9.9.9.9/32': failed() };
  assert.deepEqual(Object.keys(withoutErrors(cache)), ['1.1.1.0/24']);
});
