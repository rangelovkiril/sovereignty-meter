// TabState + what we know about each IP → the report the popup and badge show.
// Computed on demand, never stored. Plain data only: it travels in messages.

import { classify, classifyCountry, type Region, type Verdict } from './classify.ts';
import { holderName, operatorClass, type OperatorClass } from './operators.ts';
import type { TabState } from './tab-state.ts';

export interface AsnInfo {
  asn: number;
  holder: string | null; // raw as-overview holder
  regCountry: string | null;
}

/** What the resolver knows about one server IP right now. */
export type IpInfo =
  | { status: 'local' } // private address, never looked up
  | { status: 'pending' } // not looked up yet, or in flight
  | { status: 'failed' } // lookup failed recently (RIPEstat error)
  | { status: 'resolved'; asns: AsnInfo[]; locationCountry: string | null }; // asns empty: unannounced

export interface OperatorRow {
  asn: number;
  otherAsns: number[]; // further origin ASes of a multi-origin prefix
  holder: string | null; // display form
  operatorClass: OperatorClass;
  jurisdictionCountry: string | null;
  jurisdiction: Verdict;
  locationCountry: string | null; // where most of its requests were served from
  location: Verdict;
  requests: number;
}

export interface TabReport {
  pageHost: string;
  region: Region;
  /** Every completed request, with or without an IP. */
  totalRequests: number;
  /** Share (0–1) of in-or-out requests that are in; null if none are known. */
  jurisdictionInShare: number | null;
  locationInShare: number | null;
  /** Largest first. */
  operators: OperatorRow[];
  localRequests: number;
  pendingRequests: number;
  /** Jurisdiction unknown: failed lookups, unknown or disputed country. */
  unresolvedRequests: number;
  /** Part of unresolvedRequests whose lookup failed: decides the fog state. */
  failedRequests: number;
  /** No IP, and no known IP for their host either. */
  noIpRequests: number;
  /** No IP of their own, counted for their host's known IP. */
  inheritedRequests: number;
  errorCount: number;
  /** Share (0–1) of requests with an IP that went to an IPv6 address. */
  ipv6Share: number | null;
}

/** The key with the largest count; the first one on a tie. */
function largest<K>(counts: ReadonlyMap<K, number>): K | undefined {
  let best: K | undefined;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

const share = (part: number, other: number) =>
  part + other > 0 ? part / (part + other) : null;

/**
 * Requests per server IP. A request without an IP is counted for the IP its
 * host used most in this tab; if the host has no known IP, it stays no-IP.
 */
function requestsPerIp(state: TabState) {
  const perIp = new Map<string, number>();
  for (const byIp of state.requests.values()) {
    for (const [ip, count] of byIp) perIp.set(ip, (perIp.get(ip) ?? 0) + count);
  }

  let inherited = 0;
  let noIp = 0;
  for (const [host, count] of state.noIp) {
    const byIp = state.requests.get(host);
    const ip = byIp === undefined ? undefined : largest(byIp);
    if (ip === undefined) {
      noIp += count;
    } else {
      perIp.set(ip, (perIp.get(ip) ?? 0) + count);
      inherited += count;
    }
  }
  return { perIp, inherited, noIp };
}

interface RowBuilder {
  primary: AsnInfo;
  otherAsns: number[];
  jurisdiction: Verdict; // same for every IP of the row: same ASNs
  locations: Map<string | null, number>;
  requests: number;
}

export function aggregate(
  state: TabState,
  ipInfo: ReadonlyMap<string, IpInfo>,
  region: Region,
): TabReport {
  const { perIp, inherited, noIp } = requestsPerIp(state);

  const tally = { jurisdictionIn: 0, jurisdictionOut: 0, locationIn: 0, locationOut: 0 };
  let local = 0;
  let pending = 0;
  let unresolved = 0;
  let failed = 0;
  let withIp = 0;
  let ipv6 = 0;
  // One row per set of origin ASNs: a multi-origin prefix is its own row.
  const rows = new Map<string, RowBuilder>();

  for (const [ip, requests] of perIp) {
    withIp += requests;
    if (ip.includes(':')) ipv6 += requests;

    const info = ipInfo.get(ip) ?? { status: 'pending' };
    if (info.status === 'local') {
      local += requests;
      continue;
    }
    if (info.status === 'pending') {
      pending += requests;
      continue;
    }
    if (info.status === 'failed') {
      failed += requests;
      unresolved += requests;
      continue;
    }
    const [primary, ...others] = info.asns;
    if (primary === undefined) {
      unresolved += requests; // unannounced prefix
      continue;
    }

    const verdict = classify(
      {
        kind: 'public',
        registrationCountries: info.asns.map((asn) => asn.regCountry),
        locationCountry: info.locationCountry,
      },
      region,
    );
    if (verdict.jurisdiction === 'in') tally.jurisdictionIn += requests;
    else if (verdict.jurisdiction === 'out') tally.jurisdictionOut += requests;
    else unresolved += requests;
    if (verdict.location === 'in') tally.locationIn += requests;
    else if (verdict.location === 'out') tally.locationOut += requests;

    const key = info.asns.map((asn) => asn.asn).sort((a, b) => a - b).join(',');
    let row = rows.get(key);
    if (row === undefined) {
      row = {
        primary,
        otherAsns: others.map((asn) => asn.asn).sort((a, b) => a - b),
        jurisdiction: verdict.jurisdiction,
        locations: new Map(),
        requests: 0,
      };
      rows.set(key, row);
    }
    row.locations.set(info.locationCountry, (row.locations.get(info.locationCountry) ?? 0) + requests);
    row.requests += requests;
  }

  const operators: OperatorRow[] = [...rows.values()]
    .map((row) => {
      const locationCountry = largest(row.locations) ?? null;
      return {
        asn: row.primary.asn,
        otherAsns: row.otherAsns,
        holder: holderName(row.primary.holder),
        operatorClass: operatorClass(row.primary.asn),
        jurisdictionCountry: row.primary.regCountry,
        jurisdiction: row.jurisdiction,
        locationCountry,
        location: classifyCountry(locationCountry, region),
        requests: row.requests,
      };
    })
    .sort((a, b) => b.requests - a.requests || a.asn - b.asn || a.otherAsns.length - b.otherAsns.length);

  return {
    pageHost: state.pageHost,
    region,
    totalRequests: withIp + noIp,
    jurisdictionInShare: share(tally.jurisdictionIn, tally.jurisdictionOut),
    locationInShare: share(tally.locationIn, tally.locationOut),
    operators,
    localRequests: local,
    pendingRequests: pending,
    unresolvedRequests: unresolved,
    failedRequests: failed,
    noIpRequests: noIp,
    inheritedRequests: inherited,
    errorCount: state.errorCount,
    ipv6Share: withIp > 0 ? ipv6 / withIp : null,
  };
}
