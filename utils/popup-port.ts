// Background end of the popup's port: who watches which tab, and what to send.

import { browser, type Browser } from 'wxt/browser';

import type { TabReport } from './aggregate.ts';
import { logError } from './log.ts';
import { isPopupMessage, PORT_NAME, unsupportedReason, type BackgroundMessage, type PopupMessage } from './messages.ts';
import { getReport } from './report.ts';
import { clearCaches, resolve, retryFailed } from './resolver.ts';
import { ipsOf } from './tab-state.ts';
import { getTabState, trackedTabIds } from './tab-store.ts';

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
      if (state !== null) await retryFailed(ipsOf(state));
      // Always answer: the popup waits for it, even if nothing was fetched.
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
  const ips = states.reduce((all, state) => (state === null ? all : all.union(ipsOf(state))), new Set<string>());
  await Promise.all(Array.from(ips, resolve));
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
    // disconnected meanwhile; onDisconnect cleans up
  }
}

async function messageFor(tabId: number, report: TabReport | null): Promise<BackgroundMessage> {
  if (report !== null) return { type: 'report:update', report };
  // tabs.get needs no permission; `url` is there only for pages we may see.
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  return { type: 'report:unsupported', reason: unsupportedReason(tab?.url) };
}

export async function publishReport(tabId: number, report: TabReport | null): Promise<void> {
  const ports = watchers.get(tabId);
  if (ports === undefined) return;
  const message = await messageFor(tabId, report);
  ports.forEach((port) => post(port, message));
}
