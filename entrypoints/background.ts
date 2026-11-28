import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { acceptPort } from '../utils/popup-port.ts';
import { onResolved, resolve } from '../utils/resolver.ts';
import { watchSettings } from '../utils/settings-store.ts';
import { forgetTab, scheduleRefresh } from '../utils/tab-refresh.ts';
import { addCompleted, addError, removeTab, startPage, trackedTabIds } from '../utils/tab-store.ts';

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
      if (details.tabId < 0) return undefined;
      startPage(details.tabId, details.url);
      scheduleRefresh(details.tabId); // clears the previous page's number
      return undefined;
    },
    { urls: ['<all_urls>'], types: ['main_frame'] },
  );

  browser.webRequest.onCompleted.addListener(
    (details) => {
      if (details.tabId < 0) return;
      const { tabId } = details;
      addCompleted(tabId, details.url, details.ip)
        .then((serverIp) => {
          scheduleRefresh(tabId);
          return serverIp === null ? undefined : resolve(serverIp);
        })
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

  // New RIPEstat answers can change any tab's numbers.
  onResolved(() => {
    for (const tabId of trackedTabIds()) scheduleRefresh(tabId);
  });

  // Another region changes every tab's numbers.
  watchSettings(() => {
    for (const tabId of trackedTabIds()) scheduleRefresh(tabId);
  });

  // The popup connects while it is open (see utils/messages.ts).
  browser.runtime.onConnect.addListener(acceptPort);

  browser.tabs.onRemoved.addListener((tabId) => {
    forgetTab(tabId);
    removeTab(tabId).catch(logError);
  });

  // Chrome swapped a tab for another (prerender). The added tab shows its own
  // page, so its own state (if any) stands; the removed tab's state belongs to
  // a different page and is dropped rather than shown under the wrong page.
  browser.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    removeTab(removedTabId).catch(logError);
  });
});
