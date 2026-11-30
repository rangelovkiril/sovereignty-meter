import { test } from 'node:test';
import assert from 'node:assert/strict';

import { aggregate, type IpInfo } from '#/utils/rules/aggregate.ts';
import { newTabState, recordCompleted, recordError, type TabState } from '#/utils/tabs/tab-state.ts';

const CLOUDFLARE = { asn: 13335, holder: 'CLOUDFLARENET - Cloudflare, Inc.', regCountry: 'US' };
const HETZNER = { asn: 24940, holder: 'HETZNER-AS Hetzner Online GmbH', regCountry: 'DE' };
const VIVACOM = { asn: 8866, holder: 'VIVACOM-AS Vivacom Bulgaria EAD', regCountry: 'BG' };

/** A tab with `count` requests to `host` served by `ip` (undefined = no IP). */
function tab(rows: [host: string, ip: string | undefined, count: number][]): TabState {
  const state = newTabState('https://www.example.bg/', 0);
  for (const [host, ip, count] of rows) {
    for (let i = 0; i < count; i++) recordCompleted(state, `https://${host}/${i}`, ip);
  }
  return state;
}

test('headline: 90% in the EU by location, 30% by jurisdiction', () => {
  const state = tab([
    ['cdn.example', '104.22.2.1', 6], // Cloudflare, served from Sofia
    ['www.example.bg', '78.46.1.1', 3], // Hetzner, Germany
    ['tracker.example', '104.16.0.1', 1], // Cloudflare, served from the US
  ]);
  const info = new Map<string, IpInfo>([
    ['104.22.2.1', { status: 'resolved', asns: [CLOUDFLARE], locationCountry: 'BG' }],
    ['78.46.1.1', { status: 'resolved', asns: [HETZNER], locationCountry: 'DE' }],
    ['104.16.0.1', { status: 'resolved', asns: [CLOUDFLARE], locationCountry: 'US' }],
  ]);
  const report = aggregate(state, info, 'eu27');

  assert.equal(report.totalRequests, 10);
  assert.equal(report.jurisdictionInShare, 0.3);
  assert.equal(report.locationInShare, 0.9);
  assert.equal(report.unresolvedRequests, 0);
});

test('operators are grouped by ASN, largest first, with display names', () => {
  const state = tab([
    ['cdn.example', '104.22.2.1', 6],
    ['tracker.example', '104.16.0.1', 1],
    ['www.example.bg', '78.46.1.1', 3],
  ]);
  const info = new Map<string, IpInfo>([
    ['104.22.2.1', { status: 'resolved', asns: [CLOUDFLARE], locationCountry: 'BG' }],
    ['104.16.0.1', { status: 'resolved', asns: [CLOUDFLARE], locationCountry: 'US' }],
    ['78.46.1.1', { status: 'resolved', asns: [HETZNER], locationCountry: 'DE' }],
  ]);
  const [first, second, ...rest] = aggregate(state, info, 'eu27').operators;

  assert.deepEqual(first, {
    asn: 13335,
    otherAsns: [],
    holder: 'Cloudflare, Inc.',
    operatorClass: 'cdn',
    jurisdictionCountry: 'US',
    jurisdiction: 'out',
    locationCountry: 'BG', // 6 of its 7 requests
    location: 'in',
    requests: 7,
  });
  assert.equal(second?.holder, 'Hetzner Online GmbH');
  assert.equal(second?.operatorClass, 'hosting');
  assert.equal(rest.length, 0);
});

test('no-IP requests inherit their host\'s most used IP', () => {
  const state = tab([
    ['www.example.bg', '185.1.1.1', 2],
    ['www.example.bg', '185.1.1.2', 1],
    ['www.example.bg', undefined, 5], // cached → 185.1.1.1
    ['fonts.example', undefined, 4], // host never seen with an IP
  ]);
  const info = new Map<string, IpInfo>([
    ['185.1.1.1', { status: 'resolved', asns: [VIVACOM], locationCountry: 'BG' }],
    ['185.1.1.2', { status: 'resolved', asns: [VIVACOM], locationCountry: 'BG' }],
  ]);
  const report = aggregate(state, info, 'eu27');

  assert.equal(report.totalRequests, 12);
  assert.equal(report.inheritedRequests, 5);
  assert.equal(report.noIpRequests, 4);
  assert.equal(report.operators[0]?.requests, 8);
  assert.equal(report.jurisdictionInShare, 1);
});

test('unknown is never counted as outside', () => {
  const state = tab([
    ['a.example', '9.9.9.9', 1], // lookup failed
    ['b.example', '8.8.4.4', 1], // registered as "EU": not a country
    ['c.example', '5.5.5.5', 1], // multi-origin, DE and US disagree
    ['d.example', '78.46.1.1', 1], // Hetzner: in
  ]);
  const info = new Map<string, IpInfo>([
    ['9.9.9.9', { status: 'failed' }],
    ['8.8.4.4', { status: 'resolved', asns: [{ asn: 64500, holder: null, regCountry: 'EU' }], locationCountry: null }],
    ['5.5.5.5', { status: 'resolved', asns: [HETZNER, CLOUDFLARE], locationCountry: 'DE' }],
    ['78.46.1.1', { status: 'resolved', asns: [HETZNER], locationCountry: 'DE' }],
  ]);
  const report = aggregate(state, info, 'eu27');

  assert.equal(report.unresolvedRequests, 3);
  assert.equal(report.failedRequests, 1); // only 9.9.9.9 is an outage
  assert.equal(report.jurisdictionInShare, 1); // 1 in, 0 out
  // Resolved ones are still listed; the failed one is not.
  assert.deepEqual(
    report.operators.map((row) => [row.asn, row.jurisdiction, row.otherAsns]),
    [
      [24940, 'in', []],
      [24940, 'unknown', [13335]], // multi-origin prefix: its own row
      [64500, 'unknown', []],
    ],
  );
});

test('a prefix nobody announces is unresolved', () => {
  const state = tab([['x.example', '240.0.0.1', 2]]);
  const info = new Map<string, IpInfo>([['240.0.0.1', { status: 'resolved', asns: [], locationCountry: null }]]);
  const report = aggregate(state, info, 'eu27');
  assert.equal(report.unresolvedRequests, 2);
  assert.equal(report.failedRequests, 0);
  assert.equal(report.operators.length, 0);
});

test('local and pending requests stay out of the percentages', () => {
  const state = tab([
    ['router.lan', '192.168.1.1', 3],
    ['new.example', '203.0.113.9', 2], // not in the map yet → pending
    ['www.example.bg', '78.46.1.1', 1],
  ]);
  const info = new Map<string, IpInfo>([
    ['192.168.1.1', { status: 'local' }],
    ['78.46.1.1', { status: 'resolved', asns: [HETZNER], locationCountry: 'US' }],
  ]);
  const report = aggregate(state, info, 'eu27');

  assert.equal(report.localRequests, 3);
  assert.equal(report.pendingRequests, 2);
  assert.equal(report.jurisdictionInShare, 1);
  assert.equal(report.locationInShare, 0);
});

test('region changes the verdict', () => {
  const state = tab([['www.example.ch', '5.6.7.8', 1]]);
  const info = new Map<string, IpInfo>([
    ['5.6.7.8', { status: 'resolved', asns: [{ asn: 64501, holder: null, regCountry: 'CH' }], locationCountry: 'CH' }],
  ]);
  assert.equal(aggregate(state, info, 'eu27').jurisdictionInShare, 0);
  assert.equal(aggregate(state, info, 'eea-ch').jurisdictionInShare, 1);
});

test('IPv6 share, errors, empty tab', () => {
  const state = tab([
    ['a.example', '2606:4700::1111', 1],
    ['b.example', '1.1.1.1', 3],
  ]);
  recordError(state);
  const report = aggregate(state, new Map(), 'eu27');
  assert.equal(report.ipv6Share, 0.25);
  assert.equal(report.errorCount, 1);
  assert.equal(report.pageHost, 'www.example.bg');

  const empty = aggregate(newTabState('https://x.example/', 0), new Map(), 'eu27');
  assert.equal(empty.totalRequests, 0);
  assert.equal(empty.jurisdictionInShare, null);
  assert.equal(empty.locationInShare, null);
  assert.equal(empty.ipv6Share, null);
});

test('the report is plain JSON', () => {
  const state = tab([['a.example', '1.1.1.1', 1]]);
  const info = new Map<string, IpInfo>([['1.1.1.1', { status: 'resolved', asns: [CLOUDFLARE], locationCountry: null }]]);
  const report = aggregate(state, info, 'eu27');
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});
