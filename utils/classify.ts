// Classification of one request relative to the selected region. An object
// with one field per axis, so a future axis (e.g. `entity`) is one more field.

export type Region = 'eu27' | 'eea' | 'eea-ch';

/** Until the user picks another (settings). */
export const DEFAULT_REGION: Region = 'eu27';

export type Verdict = 'in' | 'out' | 'unknown' | 'local';

/** A country on its own is never `local`; only a private IP is. */
export type CountryVerdict = Exclude<Verdict, 'local'>;

export interface Classification {
  /** Registration country of the origin AS(es): whose law applies. */
  jurisdiction: Verdict;
  /** Geolocation of the server: where it is (distorted by anycast/CDNs). */
  location: Verdict;
}

/** What the resolver knows about one server IP. */
export type Resolved =
  | { kind: 'local' }
  | {
      kind: 'public';
      /** One per origin ASN; null where the lookup gave no country. */
      registrationCountries: readonly (string | null)[];
      locationCountry: string | null;
    };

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

/**
 * Two-letter codes that are not a country: RIR statistics use EU (Europe as a
 * whole) and AP (Asia-Pacific), ZZ means unknown. They say nothing about which
 * country's law applies, so they are unknown — never counted as outside.
 */
const NOT_A_COUNTRY: ReadonlySet<string> = new Set(['EU', 'AP', 'ZZ']);

export function classifyCountry(country: string | null, region: Region): CountryVerdict {
  if (country === null) return 'unknown';
  const code = country.trim().toUpperCase();
  // Anything that is not two letters (e.g. MaxMind's "?") is unknown.
  if (!/^[A-Z]{2}$/.test(code) || NOT_A_COUNTRY.has(code)) return 'unknown';
  return REGIONS[region].has(code) ? 'in' : 'out';
}

/**
 * A prefix can be announced by several origin ASes. If they all land on the
 * same side of the region border, that is the answer; if they disagree (or
 * there are none), it is unknown.
 */
export function classifyJurisdiction(
  countries: readonly (string | null)[],
  region: Region,
): CountryVerdict {
  const verdicts = new Set(countries.map((country) => classifyCountry(country, region)));
  const [only] = verdicts;
  return verdicts.size === 1 && only !== undefined ? only : 'unknown';
}

export function classify(resolved: Resolved, region: Region): Classification {
  if (resolved.kind === 'local') return { jurisdiction: 'local', location: 'local' };
  return {
    jurisdiction: classifyJurisdiction(resolved.registrationCountries, region),
    location: classifyCountry(resolved.locationCountry, region),
  };
}
