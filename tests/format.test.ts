import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flagPath, formatAsLine, formatRequests, formatShare } from '#/utils/ui/format.ts';

test('shares become whole percentages', () => {
  assert.equal(formatShare(0.314), '31%');
  assert.equal(formatShare(0.995), '100%');
  assert.equal(formatShare(0), '0%');
  assert.equal(formatShare(null), '–');
});

test('request counts', () => {
  assert.equal(formatRequests(0), '0 requests');
  assert.equal(formatRequests(1), '1 request');
  assert.equal(formatRequests(87), '87 requests');
});

test('AS line with class, and extra origins', () => {
  assert.equal(formatAsLine(13335, [], 'cdn'), 'AS13335 · CDN');
  assert.equal(formatAsLine(8866, [], 'local-isp'), 'AS8866 · Local ISP');
  assert.equal(formatAsLine(24940, [13335], 'hosting'), 'AS24940 +1 · Hosting');
});

test('flag paths only for two-letter codes', () => {
  assert.equal(flagPath('US'), '/flags/us.svg');
  assert.equal(flagPath('bg'), '/flags/bg.svg');
  assert.equal(flagPath(null), null);
  assert.equal(flagPath('?'), null);
  assert.equal(flagPath('USA'), null);
  assert.equal(flagPath('../x'), null);
});
