import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { TabReport } from '#/utils/rules/aggregate.ts';
import { badgeFor } from '#/utils/ui/badge.ts';

function report(partial: Partial<TabReport>): TabReport {
  return {
    pageHost: 'www.example.bg',
    region: 'eu27',
    totalRequests: 10,
    jurisdictionInShare: null,
    locationInShare: null,
    operators: [],
    localRequests: 0,
    pendingRequests: 0,
    unresolvedRequests: 0,
    failedRequests: 0,
    noIpRequests: 0,
    inheritedRequests: 0,
    errorCount: 0,
    ipv6Share: null,
    ...partial,
  };
}

test('no data or nothing public: no badge', () => {
  assert.equal(badgeFor(null), null);
  assert.equal(badgeFor(report({ totalRequests: 0 })), null);
  assert.equal(badgeFor(report({ totalRequests: 5, localRequests: 5 })), null); // localhost SPA
  assert.equal(badgeFor(report({ totalRequests: 5, localRequests: 2, noIpRequests: 3 })), null);
});

test('the number is the jurisdiction share, colour by the 50 % line', () => {
  assert.deepEqual(badgeFor(report({ jurisdictionInShare: 0.31 })), {
    text: '31',
    background: '#3B4C55',
    color: '#FFFFFF',
  });
  assert.deepEqual(badgeFor(report({ jurisdictionInShare: 0.9 })), {
    text: '90',
    background: '#E9B565',
    color: '#1F2D33',
  });
  assert.equal(badgeFor(report({ jurisdictionInShare: 1 }))?.text, '100');
  assert.equal(badgeFor(report({ jurisdictionInShare: 0 }))?.text, '0');
});

test('the colour follows the rounded number', () => {
  assert.equal(badgeFor(report({ jurisdictionInShare: 0.496 }))?.background, '#E9B565'); // shows 50
  assert.equal(badgeFor(report({ jurisdictionInShare: 0.494 }))?.background, '#3B4C55'); // shows 49
});

test('looking up while anything is pending', () => {
  assert.equal(badgeFor(report({ jurisdictionInShare: 0.8, pendingRequests: 1 }))?.text, '…');
});

test('fog when at least half of the public requests failed', () => {
  // 10 requests, 2 local → 8 public; 4 failed = half → fog
  assert.equal(badgeFor(report({ localRequests: 2, failedRequests: 4, jurisdictionInShare: 1 }))?.text, '?');
  // 3 of 8 failed → still a number
  assert.equal(badgeFor(report({ localRequests: 2, failedRequests: 3, jurisdictionInShare: 1 }))?.text, '100');
  // fog wins over looking up
  assert.equal(badgeFor(report({ failedRequests: 6, pendingRequests: 4 }))?.text, '?');
});

test('nothing pending but nothing known: question mark', () => {
  assert.equal(badgeFor(report({ unresolvedRequests: 10 }))?.text, '?');
});
