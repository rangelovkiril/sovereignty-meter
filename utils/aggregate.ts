// TabState + what we know about each IP → the report for badge and popup.
// Computed on demand, never stored; plain JSON, it travels in messages.

import { classify, classifyCountry, type Classification, type Region, type Verdict } from './classify.ts';
import { parseIp } from './ip.ts';
import { holderName, operatorClass, type OperatorClass } from './operators.ts';
import type { TabState } from './tab-state.ts';

export interface AsnInfo {
  asn: number;
  holder: string | null; // raw as-overview holder
  regCountry: string | null;
}

export type IpInfo =
  | { status: 'local' }
  | { status: 'pending' }
  | { status: 'failed' } // RIPEstat error, recently
  | { status: 'resolved'; asns: AsnInfo[]; locationCountry: string | null }; // no asns: unannounced

export interface OperatorRow {
  asn: number;
  otherAsns: number[]; // multi-origin prefix
  holder: string | null; // display form
  operatorClass: OperatorClass;
  jurisdictionCountry: string | null;
  jurisdiction: Verdict;
  locationCountry: string | null; // where most of its requests came from
  location: Verdict;
  requests: number;
}

export interface TabReport {
  pageHost: string;
  region: Region;
  totalRequests: number;
  jurisdictionInShare: number | null; // in / (in + out), null if neither
  locationInShare: number | null;
  operators: OperatorRow[]; // largest first
  localRequests: number;
  pendingRequests: number;
  unresolvedRequests: number; // jurisdiction unknown, for whatever reason
  failedRequests: number; // part of unresolved: lookup failed (fog)
  noIpRequests: number;
  inheritedRequests: number; // no IP of their own, counted for their host's IP
  errorCount: number;
  ipv6Share: number | null;
}

interface ResolvedIp {
  requests: number;
  primary: AsnInfo;
  others: AsnInfo[];
  locationCountry: string | null;
  verdict: Classification;
}

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
const share = (part: number, other: number) => (part + other > 0 ? part / (part + other) : null);

/** The key with the largest count; the first one on a tie (toSorted is stable). */
const largest = <K>(counts: ReadonlyMap<K, number> | undefined) =>
  counts === undefined ? undefined : [...counts].toSorted(([, a], [, b]) => b - a)[0]?.[0];

/** A request without an IP counts for the IP its host used most in this tab. */
function requestsPerIp(state: TabState) {
  const observed = state.requests
    .values()
    .flatMap((byIp) => byIp.entries())
    .toArray();
  const attributed = [...state.noIp].map(([host, count]) => ({ ip: largest(state.requests.get(host)), count }));
  const inherited = attributed.flatMap(({ ip, count }): [string, number][] => (ip === undefined ? [] : [[ip, count]]));

  const perIp = new Map(
    Map.groupBy([...observed, ...inherited], ([ip]) => ip)
      .entries()
      .map(([ip, rows]) => [ip, sum(rows.map(([, count]) => count))] as const),
  );
  return {
    perIp,
    inherited: sum(inherited.map(([, count]) => count)),
    noIp: sum(attributed.filter(({ ip }) => ip === undefined).map(({ count }) => count)),
  };
}

function operatorRow(group: ResolvedIp[], region: Region): OperatorRow | null {
  const [first] = group;
  if (first === undefined) return null;
  const locations = new Map(
    Map.groupBy(group, (ip) => ip.locationCountry)
      .entries()
      .map(([country, ips]) => [country, sum(ips.map((ip) => ip.requests))] as const),
  );
  const locationCountry = largest(locations) ?? null;
  return {
    asn: first.primary.asn,
    otherAsns: first.others.map((asn) => asn.asn).toSorted((a, b) => a - b),
    holder: holderName(first.primary.holder),
    operatorClass: operatorClass(first.primary.asn),
    jurisdictionCountry: first.primary.regCountry,
    jurisdiction: first.verdict.jurisdiction, // same ASNs, same jurisdiction
    locationCountry,
    location: classifyCountry(locationCountry, region),
    requests: sum(group.map((ip) => ip.requests)),
  };
}

export function aggregate(state: TabState, ipInfo: ReadonlyMap<string, IpInfo>, region: Region): TabReport {
  const { perIp, inherited, noIp } = requestsPerIp(state);
  const ips = [...perIp].map(([ip, requests]) => ({ ip, requests, info: ipInfo.get(ip) ?? { status: 'pending' } }));
  const requestsWhere = (keep: (ip: (typeof ips)[number]) => boolean) =>
    sum(ips.filter(keep).map(({ requests }) => requests));

  const resolved = ips.flatMap(({ requests, info }): ResolvedIp[] => {
    if (info.status !== 'resolved') return [];
    const [primary, ...others] = info.asns;
    if (primary === undefined) return [];
    const verdict = classify(
      { registrationCountries: info.asns.map((asn) => asn.regCountry), locationCountry: info.locationCountry },
      region,
    );
    return [{ requests, primary, others, locationCountry: info.locationCountry, verdict }];
  });
  const resolvedWhere = (keep: (ip: ResolvedIp) => boolean) =>
    sum(resolved.filter(keep).map(({ requests }) => requests));

  const failed = requestsWhere(({ info }) => info.status === 'failed');
  const unannounced = requestsWhere(({ info }) => info.status === 'resolved' && info.asns.length === 0);
  const jurisdictionIn = resolvedWhere(({ verdict }) => verdict.jurisdiction === 'in');
  const jurisdictionOut = resolvedWhere(({ verdict }) => verdict.jurisdiction === 'out');
  const withIp = requestsWhere(() => true);

  // One row per set of origin ASNs: a multi-origin prefix is its own row.
  const operators = Map.groupBy(resolved, (ip) =>
    [ip.primary, ...ip.others]
      .map((asn) => asn.asn)
      .toSorted((a, b) => a - b)
      .join(','),
  )
    .values()
    .map((group) => operatorRow(group, region))
    .filter((row) => row !== null)
    .toArray()
    .toSorted((a, b) => b.requests - a.requests || a.asn - b.asn || a.otherAsns.length - b.otherAsns.length);

  return {
    pageHost: state.pageHost,
    region,
    totalRequests: withIp + noIp,
    jurisdictionInShare: share(jurisdictionIn, jurisdictionOut),
    locationInShare: share(
      resolvedWhere(({ verdict }) => verdict.location === 'in'),
      resolvedWhere(({ verdict }) => verdict.location === 'out'),
    ),
    operators,
    localRequests: requestsWhere(({ info }) => info.status === 'local'),
    pendingRequests: requestsWhere(({ info }) => info.status === 'pending'),
    unresolvedRequests: failed + unannounced + resolvedWhere(({ verdict }) => verdict.jurisdiction === 'unknown'),
    failedRequests: failed,
    noIpRequests: noIp,
    inheritedRequests: inherited,
    errorCount: state.errorCount,
    ipv6Share: withIp > 0 ? requestsWhere(({ ip }) => parseIp(ip)?.kind() === 'ipv6') / withIp : null,
  };
}
