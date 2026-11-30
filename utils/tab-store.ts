// Per-tab state: memory is a cache, storage.session is the source of truth.
// Chrome stops an idle service worker after ~30 s and memory is lost; on the
// next event the state is read back from storage.session.

import { browser } from 'wxt/browser';

import { TAB_STATE_SAVE_DELAY_MS } from './config.ts';
import {
  fromStored,
  newTabState,
  recordCompleted,
  recordError,
  toStored,
  type TabState,
} from './tab-state.ts';


/** Memory cache. null = storage has nothing for this tab (we checked). */
const tabs = new Map<number, TabState | null>();
/** Storage reads in progress, so concurrent events share one read. */
const loading = new Map<number, Promise<TabState | null>>();
/** Tabs changed since the last save. */
const dirty = new Set<number>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const storageKey = (tabId: number) => `tab:${tabId}`;

export function getTabState(tabId: number): Promise<TabState | null> {
  const cached = tabs.get(tabId);
  if (cached !== undefined) return Promise.resolve(cached);

  let pending = loading.get(tabId);
  if (pending === undefined) {
    pending = load(tabId).finally(() => loading.delete(tabId));
    loading.set(tabId, pending);
  }
  return pending;
}

async function load(tabId: number): Promise<TabState | null> {
  const key = storageKey(tabId);
  const items = await browser.storage.session.get(key);
  // A navigation may have created fresh state while we were reading; it wins.
  if (!tabs.has(tabId)) tabs.set(tabId, fromStored(items[key]));
  return tabs.get(tabId) ?? null;
}

/** New top-level page in the tab: start from zero. */
export function startPage(tabId: number, pageUrl: string): void {
  tabs.set(tabId, newTabState(pageUrl, Date.now()));
  markDirty(tabId);
}

/** Returns the normalised server IP that was counted, or null. */
export async function addCompleted(tabId: number, url: string, ip: unknown): Promise<string | null> {
  const state = await getTabState(tabId);
  // No state: the page was loaded before we were running → "no data, reload".
  if (state === null) return null;
  const serverIp = recordCompleted(state, url, ip);
  markDirty(tabId);
  return serverIp;
}

export async function addError(tabId: number): Promise<void> {
  const state = await getTabState(tabId);
  if (state === null) return;
  recordError(state);
  markDirty(tabId);
}

/** Tabs with data in memory: the ones whose badge may change. */
export function trackedTabIds(): number[] {
  return [...tabs].filter(([, state]) => state !== null).map(([tabId]) => tabId);
}

export async function removeTab(tabId: number): Promise<void> {
  tabs.delete(tabId);
  dirty.delete(tabId);
  await browser.storage.session.remove(storageKey(tabId));
}

// --- Debounced saving -----------------------------------------------------------

function markDirty(tabId: number): void {
  dirty.add(tabId);
  saveTimer ??= setTimeout(() => void flush(), TAB_STATE_SAVE_DELAY_MS);
}

/** Writes all changed tabs in one storage call. */
async function flush(): Promise<void> {
  saveTimer = undefined;
  const items: Record<string, unknown> = {};
  for (const tabId of dirty) {
    const state = tabs.get(tabId);
    if (state) items[storageKey(tabId)] = toStored(state);
  }
  dirty.clear();
  try {
    await browser.storage.session.set(items);
  } catch (error) {
    console.error('Sovereignty Meter: saving tab state failed', error);
  }
}
