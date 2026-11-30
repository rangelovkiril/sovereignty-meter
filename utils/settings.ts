// Settings in storage.sync. Pure; reading and writing in settings-store.ts.

import { DEFAULT_REGION, REGIONS, type Region } from './classify.ts';
import { isRecord } from './guards.ts';

export const SETTINGS_KEY = 'settings';

export interface Settings {
  version: 1; // tells a future shape apart
  region: Region;
}

export const DEFAULT_SETTINGS: Settings = { version: 1, region: DEFAULT_REGION };

/** Own keys only: 'toString' is not a region. */
export const isRegion = (value: unknown): value is Region => typeof value === 'string' && Object.hasOwn(REGIONS, value);

/** Anything unexpected falls back to the defaults. */
export function parseSettings(value: unknown): Settings {
  return isRecord(value) && value.version === 1 && isRegion(value.region)
    ? { version: 1, region: value.region }
    : DEFAULT_SETTINGS;
}
