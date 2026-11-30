import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { logError } from '#/utils/log.ts';
import { acceptPort } from '#/utils/tabs/popup-port.ts';
import { onResolved, resolve } from '#/utils/lookup/resolver.ts';
import { watchSettings } from '#/utils/settings/settings-store.ts';
import { forgetTab, scheduleRefresh } from '#/utils/tabs/tab-refresh.ts';
import { addCompleted, addError, removeTab, startPage, trackedTabIds } from '#/utils/tabs/tab-store.ts';

const refreshAll = () => trackedTabIds().forEach((tabId) => scheduleRefresh(tabId));

// Listeners are registered synchronously: Chrome wakes the service worker for an event and needs them in place.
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
          return serverIp && resolve(serverIp);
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

  onResolved(refreshAll);
  watchSettings(refreshAll);
  browser.runtime.onConnect.addListener(acceptPort);

  browser.tabs.onRemoved.addListener((tabId) => {
    forgetTab(tabId);
    removeTab(tabId).catch(logError);
  });

  browser.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
    removeTab(removedTabId).catch(logError);
  });
});
