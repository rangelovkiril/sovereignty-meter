import { test } from 'node:test';
import assert from 'node:assert/strict';

import { formatIp } from '#/utils/network/ip.ts';
import { fromStored, newTabState, recordCompleted, recordError, serverIps, toStored } from '#/utils/tabs/tab-state.ts';

const NOW = 1_800_000_000_000;

test('a new page starts empty, with its host', () => {
  const state = newTabState('https://www.dnevnik.bg/politika?x=1', NOW);
  assert.equal(state.pageHost, 'www.dnevnik.bg');
  assert.equal(state.startedAt, NOW);
  assert.equal(state.requests.size, 0);
  assert.equal(state.noIp.size, 0);
  assert.equal(state.errorCount, 0);
});

test('requests are counted per host and normalised IP', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordCompleted(state, 'https://cdn.example.com/a.js', '104.22.2.1');
  recordCompleted(state, 'https://cdn.example.com/b.js', '104.22.2.1');
  recordCompleted(state, 'https://cdn.example.com/c.js', '::ffff:104.22.2.1'); // same server
  recordCompleted(state, 'https://cdn.example.com/d.js', '2606:4700::1111');
  recordCompleted(state, 'https://fonts.example.net/f.woff2', '104.22.2.1');

  assert.deepEqual(state.requests.get('cdn.example.com'), new Map([['104.22.2.1', 3], ['2606:4700::1111', 1]]));
  assert.deepEqual(state.requests.get('fonts.example.net'), new Map([['104.22.2.1', 1]]));
  assert.equal(state.noIp.size, 0);
});

test('missing or unusable IPs count as no-IP, per host', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordCompleted(state, 'https://example.bg/cached.png', undefined);
  recordCompleted(state, 'https://example.bg/odd.png', 'not an ip');
  recordCompleted(state, 'https://example.bg/empty.png', '');
  recordCompleted(state, 'https://cdn.example.com/firefox-cache.png', null); // Firefox, fromCache
  assert.deepEqual(state.noIp, new Map([['example.bg', 3], ['cdn.example.com', 1]]));
  assert.equal(state.requests.size, 0);
});

test('errors are counted', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordError(state);
  recordError(state);
  assert.equal(state.errorCount, 2);
});

test('a host called __proto__ cannot pollute Object.prototype', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordCompleted(state, 'http://__proto__/x', '1.2.3.4');
  assert.equal(state.requests.get('__proto__')?.get('1.2.3.4'), 1);
  assert.equal(({} as Record<string, unknown>)['1.2.3.4'], undefined);

  const restored = fromStored(JSON.parse(JSON.stringify(toStored(state))));
  assert.equal(restored?.requests.get('__proto__')?.get('1.2.3.4'), 1);
  assert.equal(({} as Record<string, unknown>)['1.2.3.4'], undefined);
});

test('stored form survives a JSON round trip', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordCompleted(state, 'https://a.example/x', '1.1.1.1');
  recordCompleted(state, 'https://a.example/y', '1.1.1.1');
  recordCompleted(state, 'https://b.example/z', '2001:db8::1');
  recordCompleted(state, 'https://b.example/c', undefined);
  recordError(state);

  const stored = toStored(state);
  assert.deepEqual(stored.requests, [
    ['a.example', '1.1.1.1', 2],
    ['b.example', '2001:db8::1', 1],
  ]);
  assert.deepEqual(stored.noIp, [['b.example', 1]]);
  assert.deepEqual(fromStored(JSON.parse(JSON.stringify(stored))), state);
});

test('malformed stored data is rejected', () => {
  const good = toStored(newTabState('https://example.bg/', NOW));
  for (const value of [
    null,
    'tab',
    [],
    { ...good, pageHost: 1 },
    { ...good, noIp: {} },
    { ...good, noIp: [['a', -1]] },
    { ...good, noIp: [['a']] },
    { ...good, errorCount: 1.5 },
    { ...good, requests: {} },
    { ...good, requests: [['a', '1.1.1.1']] },
    { ...good, requests: [['a', '1.1.1.1', '2']] },
  ]) {
    assert.equal(fromStored(value), null, JSON.stringify(value));
  }
});

test('serverIps lists each server IP once', () => {
  const state = newTabState('https://example.bg/', NOW);
  recordCompleted(state, 'https://a.example/1', '1.1.1.1');
  recordCompleted(state, 'https://b.example/1', '1.1.1.1');
  recordCompleted(state, 'https://b.example/2', '2001:db8::1');
  recordCompleted(state, 'https://c.example/1', undefined);
  assert.deepEqual(serverIps(state).map(formatIp).sort(), ['1.1.1.1', '2001:db8::1']);
});
