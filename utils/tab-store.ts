// Per-tab state: memory is a cache, storage.session the source of truth.
// Chrome stops an idle service worker after ~30 s; memory goes, storage stays.

import { browser } from 'wxt/browser';

import { TAB_STATE_SAVE_DELAY_MS } from './config.ts';
import { shareInFlight } from './in-flight.ts';
import type { Ip } from './ip.ts';
import { fromStored, newTabState, recordCompleted, recordError, toStored, type TabState } from './tab-state.ts';

const tabs = new Map<number, TabState | null>(); // null: storage has nothing (checked)
const loading = new Map<number, Promise<TabState | null>>();
const dirty = new Set<number>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const storageKey = (tabId: number) => `tab:${tabId}`;

export function getTabState(tabId: number): Promise<TabState | null> {
  const cached = tabs.get(tabId);
  return cached !== undefined ? Promise.resolve(cached) : shareInFlight(loading, tabId, () => load(tabId));
}

async function load(tabId: number): Promise<TabState | null> {
  const key = storageKey(tabId);
  const items = await browser.storage.session.get(key);
  // A navigation during the read created fresh state; it wins.
  if (!tabs.has(tabId)) tabs.set(tabId, fromStored(items[key]));
  return tabs.get(tabId) ?? null;
}

export function startPage(tabId: number, pageUrl: string): void {
  tabs.set(tabId, newTabState(pageUrl, Date.now()));
  markDirty(tabId);
}

/** The normalised server IP that was counted, or null. */
export async function addCompleted(tabId: number, url: string, ip: unknown): Promise<Ip | null> {
  const state = await getTabState(tabId);
  if (state === null) return null; // loaded before we were running
  markDirty(tabId);
  return recordCompleted(state, url, ip);
}

export async function addError(tabId: number): Promise<void> {
  const state = await getTabState(tabId);
  if (state === null) return;
  recordError(state);
  markDirty(tabId);
}

export const trackedTabIds = () =>
  tabs
    .entries()
    .filter(([, state]) => state !== null)
    .map(([tabId]) => tabId)
    .toArray();

export async function removeTab(tabId: number): Promise<void> {
  tabs.delete(tabId);
  dirty.delete(tabId);
  await browser.storage.session.remove(storageKey(tabId));
}

function markDirty(tabId: number): void {
  dirty.add(tabId);
  saveTimer ??= setTimeout(() => void flush(), TAB_STATE_SAVE_DELAY_MS);
}

async function flush(): Promise<void> {
  saveTimer = undefined;
  const items = Object.fromEntries(
    [...dirty].flatMap((tabId) => {
      const state = tabs.get(tabId);
      return state ? [[storageKey(tabId), toStored(state)]] : [];
    }),
  );
  dirty.clear();
  try {
    await browser.storage.session.set(items);
  } catch (error) {
    console.error('Sovereignty Meter: saving tab state failed', error);
  }
}
