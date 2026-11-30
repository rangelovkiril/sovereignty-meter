import { browser } from 'wxt/browser';

import type { Region } from '#/utils/rules/classify.ts';
import { parseSettings, SETTINGS_KEY, type Settings } from '#/utils/settings/settings.ts';

let current: Promise<Settings> | undefined;

export function getSettings(): Promise<Settings> {
  current ??= browser.storage.sync.get(SETTINGS_KEY).then((items) => parseSettings(items[SETTINGS_KEY]));
  return current;
}

export async function saveRegion(region: Region): Promise<void> {
  const settings: Settings = { version: 1, region };
  current = Promise.resolve(settings);
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}

export function watchSettings(onChange: () => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY];
    if (area !== 'sync' || !change) return;
    current = Promise.resolve(parseSettings(change.newValue));
    onChange();
  });
}
