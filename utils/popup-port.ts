// The background end of the popup's port: who watches which tab, and what to
// send them.

import { browser, type Browser } from 'wxt/browser';

import type { TabReport } from './aggregate.ts';
import {
  isPopupMessage,
  PORT_NAME,
  unsupportedReason,
  type BackgroundMessage,
  type PopupMessage,
} from './messages.ts';
import { getReport } from './report.ts';
import { clearCaches, resolve, retryFailed } from './resolver.ts';
import { ipsOf } from './tab-state.ts';
import { getTabState, trackedTabIds } from './tab-store.ts';

type Port = Browser.runtime.Port;

/** tabId → open popup ports showing that tab. */
const watchers = new Map<number, Set<Port>>();

function logError(error: unknown): void {
  console.error('Sovereignty Meter:', error);
}

/** runtime.onConnect: accept only our own popup's port. */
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
      watch(watched, port);
    }
    handle(message, watched, port).catch(logError);
  });
  // The popup closed (or the background is shutting down).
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
      // Always answer, even if nothing had to be fetched: the popup waits for it.
      post(port, await messageFor(tabId, await getReport(tabId)));
      return;
    }
    case 'cache:clear':
      await clearCaches();
      await resolveTrackedTabs();
      return;
  }
}

/** After the cache is cleared, every open tab's IPs need answers again. */
async function resolveTrackedTabs(): Promise<void> {
  const ips = new Set<string>();
  for (const tabId of trackedTabIds()) {
    const state = await getTabState(tabId);
    if (state !== null) for (const ip of ipsOf(state)) ips.add(ip);
  }
  await Promise.all([...ips].map((ip) => resolve(ip)));
}

function watch(tabId: number, port: Port): void {
  let ports = watchers.get(tabId);
  if (ports === undefined) {
    ports = new Set();
    watchers.set(tabId, ports);
  }
  ports.add(port);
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
    // Disconnected in the meantime; onDisconnect cleans up.
  }
}

/** A report, or why there is none (browser page vs. "reload the page"). */
async function messageFor(tabId: number, report: TabReport | null): Promise<BackgroundMessage> {
  if (report !== null) return { type: 'report:update', report };
  // tabs.get needs no permission; `url` is only there if we may see the page.
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  return { type: 'report:unsupported', reason: unsupportedReason(tab?.url) };
}

/** Called with every fresh report; sends it to popups showing that tab. */
export async function publishReport(tabId: number, report: TabReport | null): Promise<void> {
  const ports = watchers.get(tabId);
  if (ports === undefined) return;
  const message = await messageFor(tabId, report);
  for (const port of ports) post(port, message);
}
