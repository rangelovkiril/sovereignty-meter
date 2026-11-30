// Popup text. Pure.

import type { Region } from './classify.ts';
import type { OperatorClass } from './operators.ts';

export const formatShare = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`);

export const formatRequests = (count: number) => (count === 1 ? '1 request' : `${count} requests`);

const CLASS_LABELS: Readonly<Record<OperatorClass, string>> = {
  hyperscaler: 'Hyperscaler',
  cdn: 'CDN',
  hosting: 'Hosting',
  'local-isp': 'Local ISP',
  other: 'Other',
};

/** "AS13335 · CDN"; multi-origin: "AS24940 +1 · Hosting". */
export function formatAsLine(asn: number, otherAsns: readonly number[], operatorClass: OperatorClass): string {
  const extra = otherAsns.length > 0 ? ` +${otherAsns.length}` : '';
  return `AS${asn}${extra} · ${CLASS_LABELS[operatorClass]}`;
}

/** Footer: "EU-27". */
export const REGION_LABELS: Readonly<Record<Region, string>> = {
  eu27: 'EU-27',
  eea: 'EU+EEA',
  'eea-ch': 'EU+EEA+CH',
};

/** Headline: "EU jurisdiction". */
export const REGION_SHORT: Readonly<Record<Region, string>> = {
  eu27: 'EU',
  eea: 'EEA',
  'eea-ch': 'EEA+CH',
};

/** Two letters only, so "?", "EU-x" or "../x" never become a path. */
export const flagPath = (country: string | null) =>
  country !== null && /^[A-Za-z]{2}$/.test(country) ? `/flags/${country.toLowerCase()}.svg` : null;
