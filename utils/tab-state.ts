// What we observed in one tab since its last top-level navigation. Pure
// functions; the background keeps these in memory and mirrors them to
// storage.session (see tab-store.ts).

import { isCount, isRecord } from './guards.ts';
import { normalizeIp } from './ip.ts';

export interface TabState {
  pageHost: string;
  startedAt: number;
  /**
   * host → server IP → completed requests. Maps, not objects: hosts come from
   * the web, and a host named "__proto__" must not reach Object.prototype.
   */
  requests: Map<string, Map<string, number>>;
  /** Completed without a server IP: served from cache or a service worker. */
  noIpCount: number;
  /** onErrorOccurred: blocked, aborted or network errors. */
  errorCount: number;
}

/** JSON-friendly form for storage.session: Maps become [host, ip, count] rows. */
export interface StoredTabState {
  pageHost: string;
  startedAt: number;
  requests: [host: string, ip: string, count: number][];
  noIpCount: number;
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
  return { pageHost: hostOf(pageUrl), startedAt: now, requests: new Map(), noIpCount: 0, errorCount: 0 };
}

/**
 * Counts one completed request. `ip` is whatever the browser reported: the
 * types say string or missing, but Firefox sends null for cached responses.
 */
export function recordCompleted(state: TabState, url: string, ip: unknown): void {
  const serverIp = typeof ip === 'string' ? normalizeIp(ip) : null;
  if (serverIp === null) {
    state.noIpCount++;
    return;
  }
  addRequests(state, hostOf(url), serverIp, 1);
}

function addRequests(state: TabState, host: string, ip: string, count: number): void {
  let byIp = state.requests.get(host);
  if (byIp === undefined) {
    byIp = new Map();
    state.requests.set(host, byIp);
  }
  byIp.set(ip, (byIp.get(ip) ?? 0) + count);
}

export function recordError(state: TabState): void {
  state.errorCount++;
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
    noIpCount: state.noIpCount,
    errorCount: state.errorCount,
  };
}

/** Validates what storage.session gave back; null if it isn't a tab state. */
export function fromStored(value: unknown): TabState | null {
  if (!isRecord(value)) return null;
  const { pageHost, startedAt, requests, noIpCount, errorCount } = value;
  if (
    typeof pageHost !== 'string' ||
    typeof startedAt !== 'number' ||
    !Array.isArray(requests) ||
    !isCount(noIpCount) ||
    !isCount(errorCount)
  ) {
    return null;
  }

  const state: TabState = { pageHost, startedAt, requests: new Map(), noIpCount, errorCount };
  for (const row of requests) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [host, ip, count] = row;
    if (typeof host !== 'string' || typeof ip !== 'string' || !isCount(count)) return null;
    addRequests(state, host, ip, count);
  }
  return state;
}
