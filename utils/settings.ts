// User settings, kept in storage.sync (follows the user across browsers they
// sign in to). Pure: reading and writing happen in settings-store.ts.

import { DEFAULT_REGION, REGIONS, type Region } from './classify.ts';
import { isRecord } from './guards.ts';

export const SETTINGS_KEY = 'settings';

/** `version` lets a future shape be told apart from this one. */
export interface Settings {
  version: 1;
  region: Region;
}

export const DEFAULT_SETTINGS: Settings = { version: 1, region: DEFAULT_REGION };

export function isRegion(value: unknown): value is Region {
  return typeof value === 'string' && Object.hasOwn(REGIONS, value);
}

/** Whatever storage gave back; anything unexpected falls back to the defaults. */
export function parseSettings(value: unknown): Settings {
  if (isRecord(value) && value.version === 1 && isRegion(value.region)) {
    return { version: 1, region: value.region };
  }
  return DEFAULT_SETTINGS;
}
