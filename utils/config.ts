const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

export const RIPESTAT = {
  maxConcurrent: 4,
  timeoutMs: 8 * SECOND,
  maxRetries: 2,
  backoffMs: 1 * SECOND,
} as const;

export const CACHE = {
  okTtlMs: 7 * DAY,
  errorTtlMs: 10 * MINUTE,
  maxEntries: 5_000,
  saveDelayMs: 2 * SECOND,
} as const;

export const TAB_STATE_SAVE_DELAY_MS = 500;
export const REFRESH_THROTTLE_MS = 1 * SECOND;
export const POPUP_RECONNECT_DELAY_MS = 500;

export const FOG_THRESHOLD = 0.5;

export const HARBOUR = {
  maxShips: 5,
  maxScale: 4,
} as const;
