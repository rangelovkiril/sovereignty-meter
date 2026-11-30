import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';

import {
  createLimiter,
  fetchHolder,
  fetchNetworkInfo,
  parseGeo,
  parseHolder,
  parseNetworkInfo,
  parseRegistrationCountry,
  RipestatError,
  unwrap,
} from '#/utils/network/ripestat.ts';
import { parseIp, type Ip } from '#/utils/network/ip.ts';

function ip(text: string): Ip {
  const parsed = parseIp(text);
  assert.ok(parsed);
  return parsed;
}

// Response bodies below are trimmed copies of real RIPEstat answers.

test('unwrap accepts only status "ok" with a data object', () => {
  assert.deepEqual(unwrap({ status: 'ok', data: { a: 1 } }), { a: 1 });
  for (const body of [null, 'x', [], { status: 'error', data: {} }, { status: 'ok' }, { status: 'ok', data: [] }]) {
    assert.throws(() => unwrap(body), RipestatError);
  }
});

test('network-info: prefix and string ASNs', () => {
  assert.deepEqual(parseNetworkInfo({ asns: ['13335'], prefix: '1.1.1.0/24' }), {
    prefix: '1.1.1.0/24',
    originAsns: [13335],
  });
  assert.deepEqual(parseNetworkInfo({ asns: ['13335'], prefix: '2606:4700:4700:0::/48' }), {
    prefix: '2606:4700:4700::/48',
    originAsns: [13335],
  });
});

test('network-info: unannounced address', () => {
  assert.deepEqual(parseNetworkInfo({ asns: [], prefix: '' }), { prefix: null, originAsns: [] });
});

test('network-info: malformed data is rejected', () => {
  for (const data of [
    {},
    { asns: '13335', prefix: '1.1.1.0/24' },
    { asns: ['AS13335'], prefix: '1.1.1.0/24' },
    { asns: ['0'], prefix: '1.1.1.0/24' },
    { asns: ['13335'], prefix: 'nonsense' },
  ]) {
    assert.throws(() => parseNetworkInfo(data), RipestatError);
  }
});

test('as-overview: holder, empty for unallocated', () => {
  assert.equal(parseHolder({ holder: 'CLOUDFLARENET - Cloudflare, Inc.' }), 'CLOUDFLARENET - Cloudflare, Inc.');
  assert.equal(parseHolder({ holder: '' }), null);
  assert.throws(() => parseHolder({ holder: 42 }), RipestatError);
});

test('rir-stats-country: country, none for unregistered', () => {
  assert.equal(parseRegistrationCountry({ located_resources: [{ resource: '8866', location: 'BG' }] }), 'BG');
  assert.equal(parseRegistrationCountry({ located_resources: [] }), null);
  assert.throws(() => parseRegistrationCountry({}), RipestatError);
  assert.throws(() => parseRegistrationCountry({ located_resources: [{ location: 1 }] }), RipestatError);
});

test('maxmind-geo-lite: country and the sub-prefix containing the IP', () => {
  const data = {
    located_resources: [
      {
        resource: '104.22.2.1/32',
        locations: [{ country: 'US', city: 'Atlanta', resources: ['104.22.2.0/23'], covered_percentage: 100 }],
      },
    ],
  };
  assert.deepEqual(parseGeo(data, ip('104.22.2.1')), { country: 'US', prefix: '104.22.2.0/23' });
});

test('maxmind-geo-lite: "?" is unknown, prefix still kept', () => {
  const data = {
    located_resources: [
      { resource: '1.1.1.1/32', locations: [{ country: '?', resources: ['1.1.1.0/24'], covered_percentage: 100 }] },
    ],
  };
  assert.deepEqual(parseGeo(data, ip('1.1.1.1')), { country: null, prefix: '1.1.1.0/24' });
});

test('maxmind-geo-lite: no data falls back to the address itself', () => {
  assert.deepEqual(parseGeo({ located_resources: [] }, ip('240.0.0.1')), { country: null, prefix: '240.0.0.1/32' });
  assert.deepEqual(parseGeo({ located_resources: [] }, ip('2001:db8::1')), {
    country: null,
    prefix: '2001:db8::1/128',
  });
});

test('maxmind-geo-lite: a sub-prefix not containing the IP is ignored', () => {
  const data = {
    located_resources: [{ locations: [{ country: 'DE', resources: ['9.9.9.0/24'], covered_percentage: 100 }] }],
  };
  assert.deepEqual(parseGeo(data, ip('1.2.3.4')), { country: 'DE', prefix: '1.2.3.4/32' });
});

test('limiter never runs more than max tasks, in FIFO order', async () => {
  const run = createLimiter(2);
  let active = 0;
  let peak = 0;
  const started: number[] = [];
  const task = (id: number) => async () => {
    started.push(id);
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
  };
  await Promise.all([0, 1, 2, 3, 4, 5].map((id) => run(task(id))));
  assert.equal(peak, 2);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5]);
});

// --- Transport, with a fake fetch ---------------------------------------------

function fakeFetch(t: TestContext, respond: (url: URL) => Response) {
  const calls: URL[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    calls.push(url);
    await new Promise((resolve) => setTimeout(resolve, 1));
    return respond(url);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  return calls;
}

const ok = (data: unknown) => new Response(JSON.stringify({ status: 'ok', data }), { status: 200 });

test('every request carries sourceapp and only the resource', async (t) => {
  const calls = fakeFetch(t, () => ok({ asns: ['13335'], prefix: '1.1.1.0/24' }));
  await fetchNetworkInfo(ip('1.1.1.1'));
  const [url] = calls;
  assert.ok(url);
  assert.equal(url.origin + url.pathname, 'https://stat.ripe.net/data/network-info/data.json');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['resource', 'sourceapp']);
  assert.equal(url.searchParams.get('resource'), '1.1.1.1');
  assert.equal(url.searchParams.get('sourceapp'), 'sovereignty-meter');
});

test('identical requests in flight share one fetch', async (t) => {
  const calls = fakeFetch(t, () => ok({ holder: 'GOOGLE - Google LLC' }));
  const [a, b] = await Promise.all([fetchHolder(15169), fetchHolder(15169)]);
  assert.equal(a, 'GOOGLE - Google LLC');
  assert.equal(b, a);
  assert.equal(calls.length, 1);
  // Once finished, a new call fetches again (caching is not this module's job).
  await fetchHolder(15169);
  assert.equal(calls.length, 2);
});

test('5xx is retried, then succeeds', async (t) => {
  let count = 0;
  const calls = fakeFetch(t, () => (++count === 1 ? new Response('busy', { status: 503 }) : ok({ holder: 'X Y' })));
  assert.equal(await fetchHolder(64500), 'X Y');
  assert.equal(calls.length, 2);
});

test('4xx fails at once, without retry', async (t) => {
  const calls = fakeFetch(t, () => new Response(JSON.stringify({ status: 'error', data: {} }), { status: 400 }));
  await assert.rejects(fetchHolder(64501), (error) => error instanceof RipestatError && error.kind === 'http');
  assert.equal(calls.length, 1);
});

test('a body that is not JSON is invalid', async (t) => {
  fakeFetch(t, () => new Response('<html>', { status: 200 }));
  await assert.rejects(fetchHolder(64502), (error) => error instanceof RipestatError && error.kind === 'invalid');
});
