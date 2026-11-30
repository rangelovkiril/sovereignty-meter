import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS, isRegion, parseSettings } from '#/utils/settings/settings.ts';

test('valid settings are kept', () => {
  assert.deepEqual(parseSettings({ version: 1, region: 'eea' }), { version: 1, region: 'eea' });
  assert.deepEqual(parseSettings({ version: 1, region: 'eea-ch', extra: true }), { version: 1, region: 'eea-ch' });
});

test('anything else falls back to EU-27', () => {
  for (const value of [undefined, null, 'eea', {}, { version: 2, region: 'eea' }, { version: 1, region: 'world' }]) {
    assert.deepEqual(parseSettings(value), DEFAULT_SETTINGS, JSON.stringify(value));
  }
  assert.equal(DEFAULT_SETTINGS.region, 'eu27');
});

test('isRegion knows exactly the three regions', () => {
  assert.ok(isRegion('eu27') && isRegion('eea') && isRegion('eea-ch'));
  assert.ok(!isRegion('toString'));
  assert.ok(!isRegion('EU27'));
});
