import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { resolve } from '../utils/resolver.ts';
import { addCompleted, addError, removeTab, startPage } from '../utils/tab-store.ts';

function logError(error: unknown): void {
  console.error('Sovereignty Meter:', error);
}

export default defineBackground(() => {
  // All listeners are registered synchronously here: when Chrome wakes the
  // service worker for an event, the listener must already exist.
  // Read-only observers — nothing is blocked or modified. tabId -1 means the
  // request belongs to no tab (the browser itself, our RIPEstat calls).

  browser.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (details.tabId >= 0) startPage(details.tabId, details.url);
      return undefined;
    },
    { urls: ['<all_urls>'], types: ['main_frame'] },
  );

  browser.webRequest.onCompleted.addListener(
    (details) => {
      if (details.tabId < 0) return;
      addCompleted(details.tabId, details.url, details.ip)
        .then((serverIp) => (serverIp === null ? undefined : resolve(serverIp)))
        .catch(logError);
    },
    { urls: ['<all_urls>'] },
  );

  browser.webRequest.onErrorOccurred.addListener(
    (details) => {
      if (details.tabId < 0) return;
      addError(details.tabId).catch(logError);
    },
    { urls: ['<all_urls>'] },
  );

  browser.tabs.onRemoved.addListener((tabId) => {
    removeTab(tabId).catch(logError);
  });

  // Chrome swapped a tab for another (prerender). The added tab shows its own
  // page, so its own state (if any) stands; the removed tab's state belongs to
  // a different page and is dropped rather than shown under the wrong page.
  browser.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    removeTab(removedTabId).catch(logError);
  });
});
