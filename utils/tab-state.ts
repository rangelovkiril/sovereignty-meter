// What we observed in one tab since its last top-level navigation. Pure
// functions; the background keeps these in memory and mirrors them to
// storage.session (see tab-store.ts).

import { isCount, isRecord } from './guards.ts';
import { normalizeIp } from './ip.ts';

// Maps, not objects, wherever a key is a host: hosts come from the web, and a
// host named "__proto__" must not reach Object.prototype.

export interface TabState {
  pageHost: string;
  startedAt: number;
  /** host → server IP → completed requests. */
  requests: Map<string, Map<string, number>>;
  /**
   * host → completed requests without a server IP (cache, service worker).
   * Per host, so aggregation can attribute them to the host's known IP.
   */
  noIp: Map<string, number>;
  /** onErrorOccurred: blocked, aborted or network errors. */
  errorCount: number;
}

/** JSON-friendly form for storage.session: Maps become rows. */
export interface StoredTabState {
  pageHost: string;
  startedAt: number;
  requests: [host: string, ip: string, count: number][];
  noIp: [host: string, count: number][];
  errorCount: number;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function newTabState(pageUrl: string, now: number): TabState {
  return {
    pageHost: hostOf(pageUrl),
    startedAt: now,
    requests: new Map(),
    noIp: new Map(),
    errorCount: 0,
  };
}

/**
 * Counts one completed request and returns the normalised server IP, or null
 * if there was none. `ip` is whatever the browser reported: the types say
 * string or missing, but Firefox sends null for cached responses.
 */
export function recordCompleted(state: TabState, url: string, ip: unknown): string | null {
  const host = hostOf(url);
  const serverIp = typeof ip === 'string' ? normalizeIp(ip) : null;
  if (serverIp === null) addCount(state.noIp, host, 1);
  else addRequests(state, host, serverIp, 1);
  return serverIp;
}

/** Every distinct server IP seen in the tab. */
export function ipsOf(state: TabState): Set<string> {
  const ips = new Set<string>();
  for (const byIp of state.requests.values()) {
    for (const ip of byIp.keys()) ips.add(ip);
  }
  return ips;
}

export function recordError(state: TabState): void {
  state.errorCount++;
}

function addCount(counts: Map<string, number>, key: string, count: number): void {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

function addRequests(state: TabState, host: string, ip: string, count: number): void {
  let byIp = state.requests.get(host);
  if (byIp === undefined) {
    byIp = new Map();
    state.requests.set(host, byIp);
  }
  addCount(byIp, ip, count);
}

export function toStored(state: TabState): StoredTabState {
  const requests: StoredTabState['requests'] = [];
  for (const [host, byIp] of state.requests) {
    for (const [ip, count] of byIp) requests.push([host, ip, count]);
  }
  return {
    pageHost: state.pageHost,
    startedAt: state.startedAt,
    requests,
    noIp: [...state.noIp],
    errorCount: state.errorCount,
  };
}

/** Validates what storage.session gave back; null if it isn't a tab state. */
export function fromStored(value: unknown): TabState | null {
  if (!isRecord(value)) return null;
  const { pageHost, startedAt, requests, noIp, errorCount } = value;
  if (
    typeof pageHost !== 'string' ||
    typeof startedAt !== 'number' ||
    !Array.isArray(requests) ||
    !Array.isArray(noIp) ||
    !isCount(errorCount)
  ) {
    return null;
  }

  const state: TabState = { pageHost, startedAt, requests: new Map(), noIp: new Map(), errorCount };
  for (const row of requests) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [host, ip, count] = row;
    if (typeof host !== 'string' || typeof ip !== 'string' || !isCount(count)) return null;
    addRequests(state, host, ip, count);
  }
  for (const row of noIp) {
    if (!Array.isArray(row) || row.length !== 2) return null;
    const [host, count] = row;
    if (typeof host !== 'string' || !isCount(count)) return null;
    addCount(state.noIp, host, count);
  }
  return state;
}
