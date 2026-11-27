// Operator class per ASN (decides the ship type in the harbour scene) and the
// display form of a holder name. RIPEstat has no "class" field, so this is a
// small curated table; anything not in it is `other`.

export type OperatorClass = 'hyperscaler' | 'cdn' | 'hosting' | 'local-isp' | 'other';

// Holders verified with RIPEstat as-overview on 2026-11-27.
// "Local ISP" means Bulgarian access providers for now.
const CLASSES: Readonly<Record<number, OperatorClass>> = {
  // Hyperscalers: global networks of the largest platforms
  16509: 'hyperscaler', // Amazon (AMAZON-02)
  14618: 'hyperscaler', // Amazon (AMAZON-AES)
  15169: 'hyperscaler', // Google
  396982: 'hyperscaler', // Google Cloud
  8075: 'hyperscaler', // Microsoft
  31898: 'hyperscaler', // Oracle Cloud
  45102: 'hyperscaler', // Alibaba Cloud
  32934: 'hyperscaler', // Meta (own global network, no public cloud)

  // CDNs
  13335: 'cdn', // Cloudflare
  20940: 'cdn', // Akamai International
  16625: 'cdn', // Akamai Technologies
  54113: 'cdn', // Fastly
  60068: 'cdn', // CDN77 (Datacamp)
  199524: 'cdn', // Gcore
  200325: 'cdn', // Bunny CDN

  // Hosting and cloud servers
  24940: 'hosting', // Hetzner
  16276: 'hosting', // OVHcloud
  14061: 'hosting', // DigitalOcean
  63949: 'hosting', // Akamai Connected Cloud (Linode)
  20473: 'hosting', // Vultr
  12876: 'hosting', // Scaleway
  51167: 'hosting', // Contabo
  8560: 'hosting', // IONOS
  47583: 'hosting', // Hostinger
  26496: 'hosting', // GoDaddy
  9009: 'hosting', // M247
  201200: 'hosting', // SuperHosting.BG

  // Local (Bulgarian) ISPs
  8866: 'local-isp', // Vivacom
  43205: 'local-isp', // Vivacom (ex-Bulsatcom)
  8717: 'local-isp', // A1 Bulgaria
  12716: 'local-isp', // A1 Bulgaria
  13124: 'local-isp', // A1 Bulgaria
  35141: 'local-isp', // A1 Bulgaria
  29244: 'local-isp', // CETIN Bulgaria (Yettel's network, ex-Telenor)
  34224: 'local-isp', // Neterra
  8262: 'local-isp', // Evolink
};

export function operatorClass(asn: number): OperatorClass {
  return CLASSES[asn] ?? 'other';
}

/**
 * as-overview gives "<AS name> <holder>". ARIN and APNIC put " - " between
 * them ("CLOUDFLARENET - Cloudflare, Inc."), RIPE NCC only a space
 * ("HETZNER-AS Hetzner Online GmbH"). The AS name never contains spaces, so:
 * drop the first word and a following "-". A lone word is kept as is.
 */
export function holderName(raw: string | null): string | null {
  if (raw === null) return null;
  const text = raw.trim();
  if (text === '') return null;
  const match = /^\S+\s+(?:-\s+)?(.+)$/.exec(text);
  return match?.[1] ?? text;
}
