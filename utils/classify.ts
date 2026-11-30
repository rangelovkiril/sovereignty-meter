// Classification relative to the selected region: one field per axis, so a
// future axis (e.g. `entity`) is one more field.

export type Region = 'eu27' | 'eea' | 'eea-ch';
export const DEFAULT_REGION: Region = 'eu27';

/** Local addresses never get here: they are counted on their own. */
export type Verdict = 'in' | 'out' | 'unknown';

export interface Classification {
  jurisdiction: Verdict; // registration country of the origin AS(es)
  location: Verdict; // where the server is (anycast distorts it)
}

// ISO 3166-1 alpha-2, as RIPEstat reports them (Greece is GR, not EL).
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

// RIR statistics use EU (Europe as a whole) and AP (Asia-Pacific); ZZ is
// unknown. None says whose law applies, so: unknown, never outside.
const NOT_A_COUNTRY: ReadonlySet<string> = new Set(['EU', 'AP', 'ZZ']);

export function classifyCountry(country: string | null, region: Region): Verdict {
  const code = country?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(code) || NOT_A_COUNTRY.has(code)) return 'unknown'; // incl. MaxMind's "?"
  return REGIONS[region].has(code) ? 'in' : 'out';
}

/** Several origin ASes: agreed side of the border, or unknown. */
export function classifyJurisdiction(countries: readonly (string | null)[], region: Region): Verdict {
  const verdicts = [...new Set(countries.map((country) => classifyCountry(country, region)))];
  return verdicts.length === 1 && verdicts[0] !== undefined ? verdicts[0] : 'unknown';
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
