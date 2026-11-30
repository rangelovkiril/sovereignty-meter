import { DEFAULT_REGION, REGIONS, type Region } from '#/utils/rules/classify.ts';
import { isRecord } from '#/utils/guards.ts';

export const SETTINGS_KEY = 'settings';

export interface Settings {
  version: 1;
  region: Region;
}

export const DEFAULT_SETTINGS: Settings = { version: 1, region: DEFAULT_REGION };

export const isRegion = (value: unknown): value is Region => typeof value === 'string' && Object.hasOwn(REGIONS, value);

export function parseSettings(value: unknown): Settings {
  return isRecord(value) && value.version === 1 && isRegion(value.region)
    ? { version: 1, region: value.region }
    : DEFAULT_SETTINGS;
}
