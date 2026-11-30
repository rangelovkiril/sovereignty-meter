import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { logError } from '../utils/log.ts';
import { acceptPort } from '../utils/popup-port.ts';
import { onResolved, resolve } from '../utils/resolver.ts';
import { watchSettings } from '../utils/settings-store.ts';
import { forgetTab, scheduleRefresh } from '../utils/tab-refresh.ts';
import { addCompleted, addError, removeTab, startPage, trackedTabIds } from '../utils/tab-store.ts';

const refreshAll = () => trackedTabIds().forEach((tabId) => scheduleRefresh(tabId));

// Every listener is registered synchronously: Chrome wakes the service worker
// for an event, and the listener must already be there. Observers only —
// nothing is blocked. tabId -1: no tab (the browser itself, our RIPEstat calls).
export default defineBackground(() => {
  browser.webRequest.onBeforeRequest.addListener(
    ({ tabId, url }) => {
      if (tabId < 0) return undefined;
      startPage(tabId, url);
      scheduleRefresh(tabId);
      return undefined;
    },
    { urls: ['<all_urls>'], types: ['main_frame'] },
  );

  browser.webRequest.onCompleted.addListener(
    ({ tabId, url, ip }) => {
      if (tabId < 0) return;
      addCompleted(tabId, url, ip)
        .then((serverIp) => {
          scheduleRefresh(tabId);
          return serverIp === null ? undefined : resolve(serverIp);
        })
        .catch(logError);
    },
    { urls: ['<all_urls>'] },
  );

  browser.webRequest.onErrorOccurred.addListener(
    ({ tabId }) => {
      if (tabId >= 0) addError(tabId).catch(logError);
    },
    { urls: ['<all_urls>'] },
  );

  onResolved(refreshAll); // new answers can change any tab's numbers
  watchSettings(refreshAll); // so can another region
  browser.runtime.onConnect.addListener(acceptPort);

  browser.tabs.onRemoved.addListener((tabId) => {
    forgetTab(tabId);
    removeTab(tabId).catch(logError);
  });

  // Prerender swap: the added tab shows another page, so the removed tab's
  // state is dropped, not moved.
  browser.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    removeTab(removedTabId).catch(logError);
  });
});
