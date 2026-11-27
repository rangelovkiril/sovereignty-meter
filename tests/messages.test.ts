import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isBackgroundMessage, isPopupMessage, unsupportedReason } from '../utils/messages.ts';

test('popup messages are validated', () => {
  assert.ok(isPopupMessage({ type: 'report:watch', tabId: 7 }));
  assert.ok(isPopupMessage({ type: 'lookup:retry' }));
  assert.ok(isPopupMessage({ type: 'cache:clear' }));
  for (const value of [
    null,
    'report:watch',
    {},
    { type: 'report:watch' },
    { type: 'report:watch', tabId: '7' },
    { type: 'report:watch', tabId: -1 },
    { type: 'report:watch', tabId: 1.5 },
    { type: 'eval', code: 'x' },
  ]) {
    assert.ok(!isPopupMessage(value), JSON.stringify(value));
  }
});

test('background messages are validated', () => {
  assert.ok(isBackgroundMessage({ type: 'report:update', report: { totalRequests: 0 } }));
  assert.ok(isBackgroundMessage({ type: 'report:unsupported', reason: 'no-data' }));
  assert.ok(!isBackgroundMessage({ type: 'report:update' }));
  assert.ok(!isBackgroundMessage({ type: 'report:unsupported', reason: 'other' }));
});

test('no URL, or not http(s): a browser page', () => {
  assert.equal(unsupportedReason(undefined), 'restricted-url');
  assert.equal(unsupportedReason('about:blank'), 'restricted-url');
  assert.equal(unsupportedReason('chrome://settings/'), 'restricted-url');
  assert.equal(unsupportedReason('moz-extension://abc/popup.html'), 'restricted-url');
  assert.equal(unsupportedReason('not a url'), 'restricted-url');
});

test('extension stores are restricted, other pages need a reload', () => {
  assert.equal(unsupportedReason('https://chromewebstore.google.com/detail/x'), 'restricted-url');
  assert.equal(unsupportedReason('https://addons.mozilla.org/bg/firefox/'), 'restricted-url');
  assert.equal(unsupportedReason('https://www.dnevnik.bg/'), 'no-data');
});
