// What one tab requested since its last top-level navigation. Pure.

import { isCount, isRecord } from './guards.ts';
import { formatIp, parseIp, type Ip } from './ip.ts';

// Maps wherever a key is a host: hosts come from the web, and a host named
// "__proto__" must not reach Object.prototype.
export interface TabState {
  pageHost: string;
  startedAt: number;
  requests: Map<string, Map<string, number>>; // host → server IP → count
  noIp: Map<string, number>; // host → count without a server IP
  errorCount: number;
}

/** JSON form for storage.session. */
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
  return { pageHost: hostOf(pageUrl), startedAt: now, requests: new Map(), noIp: new Map(), errorCount: 0 };
}

const increment = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

/** `ip` is unknown: the types say string or missing, but Firefox sends null for cached responses. */
export function recordCompleted(state: TabState, url: string, ip: unknown): Ip | null {
  const host = hostOf(url);
  const serverIp = typeof ip === 'string' ? parseIp(ip) : null;
  if (serverIp === null) {
    increment(state.noIp, host);
  } else {
    const byIp = state.requests.get(host) ?? new Map<string, number>();
    state.requests.set(host, increment(byIp, formatIp(serverIp)));
  }
  return serverIp;
}

export function recordError(state: TabState): void {
  state.errorCount++;
}

/** Each server IP once, parsed back from the canonical keys. */
export const serverIps = (state: TabState): Ip[] =>
  [...new Set(state.requests.values().flatMap((byIp) => byIp.keys()))].map(parseIp).filter((ip) => ip !== null);

export function toStored(state: TabState): StoredTabState {
  return {
    pageHost: state.pageHost,
    startedAt: state.startedAt,
    requests: state.requests
      .entries()
      .flatMap(([host, byIp]) => byIp.entries().map(([ip, count]): [string, string, number] => [host, ip, count]))
      .toArray(),
    noIp: [...state.noIp],
    errorCount: state.errorCount,
  };
}

const isRequestRow = (row: unknown): row is [string, string, number] =>
  Array.isArray(row) && row.length === 3 && typeof row[0] === 'string' && typeof row[1] === 'string' && isCount(row[2]);

const isNoIpRow = (row: unknown): row is [string, number] =>
  Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && isCount(row[1]);

/** null if storage held something else. */
export function fromStored(value: unknown): TabState | null {
  if (!isRecord(value)) return null;
  const { pageHost, startedAt, requests, noIp, errorCount } = value;
  if (
    typeof pageHost !== 'string' ||
    typeof startedAt !== 'number' ||
    !isCount(errorCount) ||
    !Array.isArray(requests) ||
    !requests.every(isRequestRow) ||
    !Array.isArray(noIp) ||
    !noIp.every(isNoIpRow)
  ) {
    return null;
  }
  return {
    pageHost,
    startedAt,
    requests: new Map(
      Map.groupBy(requests, ([host]) => host)
        .entries()
        .map(([host, rows]) => [host, new Map(rows.map(([, ip, count]) => [ip, count]))] as const),
    ),
    noIp: new Map(noIp),
    errorCount,
  };
}
