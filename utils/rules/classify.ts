export type Region = 'eu27' | 'eea' | 'eea-ch';
export const DEFAULT_REGION: Region = 'eu27';

export type Verdict = 'in' | 'out' | 'unknown';

export interface Classification {
  jurisdiction: Verdict;
  location: Verdict;
}

const EU27 = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
];
const EEA_EXTRA = ['IS', 'LI', 'NO'];

export const REGIONS: Readonly<Record<Region, ReadonlySet<string>>> = {
  eu27: new Set(EU27),
  eea: new Set([...EU27, ...EEA_EXTRA]),
  'eea-ch': new Set([...EU27, ...EEA_EXTRA, 'CH']),
};

// RIR codes for Europe as a whole, Asia-Pacific, unknown: they don't say whose law applies.
const NOT_A_COUNTRY: ReadonlySet<string> = new Set(['EU', 'AP', 'ZZ']);

export function classifyCountry(country: string | null, region: Region): Verdict {
  const code = country?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code) || NOT_A_COUNTRY.has(code)) return 'unknown';
  return REGIONS[region].has(code) ? 'in' : 'out';
}

export function classifyJurisdiction(countries: readonly (string | null)[], region: Region): Verdict {
  const verdicts = [...new Set(countries.map((country) => classifyCountry(country, region)))];
  const [only, ...others] = verdicts;
  return only && others.length === 0 ? only : 'unknown';
}

export function classify(
  ip: { registrationCountries: readonly (string | null)[]; locationCountry: string | null },
  region: Region,
): Classification {
  return {
    jurisdiction: classifyJurisdiction(ip.registrationCountries, region),
    location: classifyCountry(ip.locationCountry, region),
  };
}
