// Text the popup shows. Pure, so it can be tested without a DOM.

import type { Region } from './classify.ts';
import type { OperatorClass } from './operators.ts';

/** 0.314 → "31%"; null (nothing known) → "–". */
export function formatShare(share: number | null): string {
  return share === null ? '–' : `${Math.round(share * 100)}%`;
}

export function formatRequests(count: number): string {
  return count === 1 ? '1 request' : `${count} requests`;
}

const CLASS_LABELS: Readonly<Record<OperatorClass, string>> = {
  hyperscaler: 'Hyperscaler',
  cdn: 'CDN',
  hosting: 'Hosting',
  'local-isp': 'Local ISP',
  other: 'Other',
};

/** "AS13335 · CDN"; a multi-origin prefix: "AS24940 +1 · Hosting". */
export function formatAsLine(asn: number, otherAsns: readonly number[], operatorClass: OperatorClass): string {
  const extra = otherAsns.length > 0 ? ` +${otherAsns.length}` : '';
  return `AS${asn}${extra} · ${CLASS_LABELS[operatorClass]}`;
}

/** Footer name of the region, e.g. "EU-27". */
export const REGION_LABELS: Readonly<Record<Region, string>> = {
  eu27: 'EU-27',
  eea: 'EU+EEA',
  'eea-ch': 'EU+EEA+CH',
};

/** Headline wording: "EU jurisdiction", "EEA jurisdiction", … */
export const REGION_SHORT: Readonly<Record<Region, string>> = {
  eu27: 'EU',
  eea: 'EEA',
  'eea-ch': 'EEA+CH',
};

/** A flag file exists for two-letter ISO codes; "EU", "?" etc. get none. */
export function flagPath(country: string | null): string | null {
  if (country === null || !/^[A-Za-z]{2}$/.test(country)) return null;
  return `/flags/${country.toLowerCase()}.svg`;
}
