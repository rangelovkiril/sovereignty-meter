// Reads and writes settings in storage.sync. Used by the background (to
// classify) and by the popup (to show and change them).

import { browser } from 'wxt/browser';

import type { Region } from './classify.ts';
import { parseSettings, SETTINGS_KEY, type Settings } from './settings.ts';

let current: Promise<Settings> | undefined;

/** Read once, then kept up to date by watchSettings. */
export function getSettings(): Promise<Settings> {
  current ??= browser.storage.sync.get(SETTINGS_KEY).then((items) => parseSettings(items[SETTINGS_KEY]));
  return current;
}

export async function saveRegion(region: Region): Promise<void> {
  const settings: Settings = { version: 1, region };
  current = Promise.resolve(settings); // the popup has no watcher of its own
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}

/**
 * Calls `onChange` whenever the settings change — from our popup, or synced
 * from another device. Register it synchronously in the background's main().
 */
export function watchSettings(onChange: () => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY];
    if (area !== 'sync' || change === undefined) return;
    current = Promise.resolve(parseSettings(change.newValue));
    onChange();
  });
}
