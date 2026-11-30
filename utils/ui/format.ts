import type { Region } from '#/utils/rules/classify.ts';
import type { OperatorClass } from '#/utils/rules/operators.ts';

export const formatShare = (share: number | null) => (share === null ? '–' : `${Math.round(share * 100)}%`);

export const formatRequests = (count: number) => (count === 1 ? '1 request' : `${count} requests`);

const CLASS_LABELS: Readonly<Record<OperatorClass, string>> = {
  hyperscaler: 'Hyperscaler',
  cdn: 'CDN',
  hosting: 'Hosting',
  'local-isp': 'Local ISP',
  other: 'Other',
};

export function formatAsLine(asn: number, otherAsns: readonly number[], operatorClass: OperatorClass): string {
  const extra = otherAsns.length > 0 ? ` +${otherAsns.length}` : '';
  return `AS${asn}${extra} · ${CLASS_LABELS[operatorClass]}`;
}

export const REGION_LABELS: Readonly<Record<Region, string>> = {
  eu27: 'EU-27',
  eea: 'EU+EEA',
  'eea-ch': 'EU+EEA+CH',
};

export const REGION_SHORT: Readonly<Record<Region, string>> = {
  eu27: 'EU',
  eea: 'EEA',
  'eea-ch': 'EEA+CH',
};

export const flagPath = (country: string | null) =>
  country && /^[A-Za-z]{2}$/.test(country) ? `/flags/${country.toLowerCase()}.svg` : null;
