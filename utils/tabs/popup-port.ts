import { browser, type Browser } from 'wxt/browser';

import type { TabReport } from '#/utils/rules/aggregate.ts';
import { isPresent } from '#/utils/guards.ts';
import { logError } from '#/utils/log.ts';
import { isPopupMessage, PORT_NAME, unsupportedReason, type BackgroundMessage, type PopupMessage } from '#/utils/messages.ts';
import { getReport } from '#/utils/tabs/report.ts';
import { clearCaches, resolve, retryFailed } from '#/utils/lookup/resolver.ts';
import { serverIps } from '#/utils/tabs/tab-state.ts';
import { getTabState, trackedTabIds } from '#/utils/tabs/tab-store.ts';

type Port = Browser.runtime.Port;

const watchers = new Map<number, Set<Port>>();

export function acceptPort(port: Port): void {
  if (port.name !== PORT_NAME || port.sender?.id !== browser.runtime.id) {
    port.disconnect();
    return;
  }
  let watched: number | null = null;
  port.onMessage.addListener((message: unknown) => {
    if (!isPopupMessage(message)) return;
    if (message.type === 'report:watch') {
      if (watched !== null) unwatch(watched, port);
      watched = message.tabId;
      watchers.set(watched, (watchers.get(watched) ?? new Set()).add(port));
    }
    handle(message, watched, port).catch(logError);
  });
  port.onDisconnect.addListener(() => {
    if (watched !== null) unwatch(watched, port);
  });
}

async function handle(message: PopupMessage, tabId: number | null, port: Port): Promise<void> {
  switch (message.type) {
    case 'report:watch':
      post(port, await messageFor(message.tabId, await getReport(message.tabId)));
      return;
    case 'lookup:retry': {
      if (tabId === null) return;
      const state = await getTabState(tabId);
      await retryFailed(state ? serverIps(state) : []);
      post(port, await messageFor(tabId, await getReport(tabId)));
      return;
    }
    case 'cache:clear':
      await clearCaches();
      await resolveTrackedTabs();
      return;
  }
}

async function resolveTrackedTabs(): Promise<void> {
  const states = await Promise.all(trackedTabIds().map(getTabState));
  await Promise.all(states.filter(isPresent).flatMap(serverIps).map(resolve));
}

function unwatch(tabId: number, port: Port): void {
  const ports = watchers.get(tabId);
  ports?.delete(port);
  if (ports?.size === 0) watchers.delete(tabId);
}

function post(port: Port, message: BackgroundMessage): void {
  try {
    port.postMessage(message);
  } catch {
  }
}

async function messageFor(tabId: number, report: TabReport | null): Promise<BackgroundMessage> {
  if (report) return { type: 'report:update', report };
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  return { type: 'report:unsupported', reason: unsupportedReason(tab?.url) };
}

export async function publishReport(tabId: number, report: TabReport | null): Promise<void> {
  const ports = watchers.get(tabId);
  if (!ports) return;
  const message = await messageFor(tabId, report);
  ports.forEach((port) => post(port, message));
}
