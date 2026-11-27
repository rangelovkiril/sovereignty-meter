import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classify, classifyCountry, classifyJurisdiction, REGIONS } from '../utils/classify.ts';

test('regions have the right members', () => {
  assert.equal(REGIONS.eu27.size, 27);
  assert.equal(REGIONS.eea.size, 30);
  assert.equal(REGIONS['eea-ch'].size, 31);
  assert.ok(REGIONS.eu27.has('GR'));
  assert.ok(!REGIONS.eu27.has('GB'));
});

test('country is in or out depending on the region', () => {
  assert.equal(classifyCountry('BG', 'eu27'), 'in');
  assert.equal(classifyCountry('US', 'eu27'), 'out');
  assert.equal(classifyCountry('GB', 'eea-ch'), 'out');

  assert.equal(classifyCountry('NO', 'eu27'), 'out');
  assert.equal(classifyCountry('NO', 'eea'), 'in');

  assert.equal(classifyCountry('CH', 'eea'), 'out');
  assert.equal(classifyCountry('CH', 'eea-ch'), 'in');
});

test('country codes are case- and whitespace-insensitive', () => {
  assert.equal(classifyCountry('de', 'eu27'), 'in');
  assert.equal(classifyCountry(' NL ', 'eu27'), 'in');
});

test('missing or non-country codes are unknown, never out', () => {
  for (const code of [null, '', '?', 'EU', 'AP', 'ZZ', 'USA', '1A']) {
    assert.equal(classifyCountry(code, 'eu27'), 'unknown', `code ${JSON.stringify(code)}`);
  }
});

test('multi-origin jurisdiction: agreement counts, disagreement is unknown', () => {
  assert.equal(classifyJurisdiction(['DE'], 'eu27'), 'in');
  assert.equal(classifyJurisdiction(['DE', 'FR'], 'eu27'), 'in');
  assert.equal(classifyJurisdiction(['US', 'GB'], 'eu27'), 'out');
  assert.equal(classifyJurisdiction(['DE', 'US'], 'eu27'), 'unknown');
  assert.equal(classifyJurisdiction(['DE', null], 'eu27'), 'unknown');
  assert.equal(classifyJurisdiction([], 'eu27'), 'unknown');
});

test('classify fills both axes independently', () => {
  // Cloudflare: registered in the US, served from Sofia.
  assert.deepEqual(
    classify({ kind: 'public', registrationCountries: ['US'], locationCountry: 'BG' }, 'eu27'),
    { jurisdiction: 'out', location: 'in' },
  );
  // Anycast with no known location.
  assert.deepEqual(
    classify({ kind: 'public', registrationCountries: ['US'], locationCountry: '?' }, 'eu27'),
    { jurisdiction: 'out', location: 'unknown' },
  );
  assert.deepEqual(classify({ kind: 'local' }, 'eu27'), {
    jurisdiction: 'local',
    location: 'local',
  });
});
