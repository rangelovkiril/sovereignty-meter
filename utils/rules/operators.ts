export type OperatorClass = 'hyperscaler' | 'cdn' | 'hosting' | 'local-isp' | 'other';

const CLASSES: Readonly<Record<number, OperatorClass>> = {
  16509: 'hyperscaler', // Amazon (AMAZON-02)
  14618: 'hyperscaler', // Amazon (AMAZON-AES)
  15169: 'hyperscaler', // Google
  396982: 'hyperscaler', // Google Cloud
  8075: 'hyperscaler', // Microsoft
  31898: 'hyperscaler', // Oracle Cloud
  45102: 'hyperscaler', // Alibaba Cloud
  32934: 'hyperscaler', // Meta (own global network, no public cloud)

  13335: 'cdn', // Cloudflare
  20940: 'cdn', // Akamai International
  16625: 'cdn', // Akamai Technologies
  54113: 'cdn', // Fastly
  60068: 'cdn', // CDN77 (Datacamp)
  199524: 'cdn', // Gcore
  200325: 'cdn', // Bunny CDN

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

export const operatorClass = (asn: number): OperatorClass => CLASSES[asn] ?? 'other';

// ARIN/APNIC: "CLOUDFLARENET - Cloudflare, Inc."; RIPE NCC: "HETZNER-AS Hetzner Online GmbH".
export function holderName(raw: string | null): string | null {
  const text = raw?.trim() ?? '';
  if (text === '') return null;
  return /^\S+\s+(?:-\s+)?(.+)$/.exec(text)?.[1] ?? text;
}
