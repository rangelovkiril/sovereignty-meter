# PLAN.md

Living plan for Sovereignty Meter. Rules for working on the code are in
`CLAUDE.md`; this file holds what we build, how, and in what order. Update the
**Status** and **Findings** sections as work progresses.

Design: `docs/brand/` — `BRAND.md` (the brand book as text, including state
copy), `tokens.css` (all colours, both themes) and `source/` (original
artboards as reference HTML; lift SVG geometry for the scene, ships and icon
from there). Exported from the Claude Design canvas "Sovereignty Meter —
посоки", page Brand book; the Exploration page is history.

## 1. What it is

Sovereignty Meter shows under whose jurisdiction the infrastructure serving the
current page is.

- Passively observes completed requests per tab (`webRequest.onCompleted`) and
  records the server IP. Read-only — nothing is blocked or modified.
- Looks each IP up in RIPEstat: prefix → origin ASN → holder → country of
  registration (**jurisdiction**) + geolocation (**location**, the secondary
  axis, because CDNs and anycast distort it).
- Caches results locally by prefix, so most IPs never reach the API.
- Popup shows both percentages, a harbour scene and a list of operators.
  The toolbar badge shows EU-jurisdiction %.

The insight the UI exists to show: a page can be 90% "in the EU" by location
and 30% by jurisdiction.

### Vision (not in scope)

The network layer is the first of several layers of digital sovereignty:
services (whose analytics, captcha, payments, fonts), data (cookies, trackers,
where forms post), dependencies (what breaks without a foreign provider). In
the harbour metaphor these arrive later as more traffic. The only concession
now: classification is an object with axes, so a future `entity` axis fits.

## 2. Scope

**MVP**
- Per-tab collection of server IPs, reset on new top-level navigation.
- IP → prefix + origin ASN → holder + jurisdiction + location; local cache
  with TTL; dedup, concurrency limit, timeout, backoff.
- Popup per the design: headline numbers, harbour scene, operator list,
  unresolved count, IPv6 share, all states (below).
- Badge per the design.
- Settings: region definition (EU-27 / EU+EEA / EU+EEA+CH).
- Operator class (hyperscaler / CDN / hosting / local ISP / other) from a
  curated ASN table.
- Dark theme via `prefers-color-scheme`.
- Release: Chrome zip + AMO-signed unlisted `.xpi` on GitHub Releases via CI.

**Nice-to-have, in order**
1. First-party vs third-party split.
2. RPKI status per prefix (RIPEstat `rpki-validation`, cached by prefix).
3. `<all_urls>` as an optional permission requested on first popup open.
4. Proxy/VPN warning.
5. Listed AMO submission from CI (`wxt submit`).

**Out:** DNSSEC, content scripts, byte-volume accounting, cookies.

## 3. Decisions

| Decision | Choice | Why |
|---|---|---|
| Toolchain | Node (Active LTS, pinned in `.node-version`) + npm | Standard for WXT/Vite; AMO reviewers rebuild with `npm ci`; nothing extra to explain |
| UI | Vanilla TS + DOM + plain CSS | Small UI; no framework to defend |
| WXT auto-imports | Off (`imports: false`) | Explicit imports, no magic |
| Primary axis | Jurisdiction = RIR registration country of the **origin ASN** | Sovereignty is about law, not geography; origin AS, not prefix holder (BYOIP) |
| Secondary axis | Location = RIPEstat `maxmind-geo-lite` for the prefix | Shown, but labelled as distorted by anycast |
| Operator class | Curated table, ~30 common ASNs → class; else `other` | RIPEstat has no such field; honest and explainable |
| Flags | flag-icons SVGs (4×3) copied into `public/flags/` with its MIT licence | Assets, not code; emoji flags don't render on Windows |
| Fonts | Nunito + JetBrains Mono as local woff2 (OFL) | Loading Google Fonts from a sovereignty tool would be an own goal |
| Scene rendering | Ship templates as SVG `<symbol>` in popup HTML; code places `<use>` | Little code, no `innerHTML`, easy to explain |
| Tests | Node's built-in `node:test` for pure utils | No test framework dependency |
| Browsers | Chrome MV3, Firefox MV2 (WXT defaults) | Same code; SW lifecycle handling matters only in Chrome |

## 4. Architecture

```
webRequest.onBeforeRequest (main_frame) ──► reset TabState
webRequest.onCompleted ──► normalise IP ──► TabState (storage.session)
                                  │
                                  └─► Resolver ──► prefix cache (LPM, storage.local)
                                          │ miss
                                          └─► RIPEstat queue (≤4 concurrent, dedupe,
                                                    timeout, backoff, sourceapp)
                             Aggregator ◄───────────┘
                             │        │
                       badge update   port.postMessage ──► popup (live)
```

**Background** is the only place with logic. All listeners are registered
synchronously in `main()`. In-memory maps are a cache; `storage.session` is
the source of truth per tab; writes are debounced (~500 ms) and data is
rehydrated lazily on wake. `tabs.onRemoved` deletes state, `tabs.onReplaced`
moves it (Chrome prerender). Requests with `tabId === -1` are ignored.

**Resolver.** Normalise IP (IPv4-mapped IPv6, brackets, case). Private ranges
(RFC1918, `127/8`, `::1`, `fc00::/7`, `169.254/16`, `100.64/10`) → `local`, no
lookup. Otherwise longest-prefix match against cached prefixes (linear scan
with `BigInt` masks, v4 and v6 alike). On a miss:

| Call | Resource | Gives | Cached by |
|---|---|---|---|
| `network-info` | IP | prefix, origin ASN(s) | prefix |
| `as-overview` | ASN | holder name | ASN |
| `rir-stats-country` | ASN | registration country (jurisdiction) | ASN |
| `maxmind-geo-lite` | prefix | location(s), possibly several with % | prefix |

In-flight lookups are deduplicated with `Map<string, Promise>`. Timeout 8 s
(`AbortSignal.timeout`), two retries with exponential backoff on 429/5xx,
negative cache ~10 min. Every response is validated with type guards.

**Classification** per request:
`{ jurisdiction: 'in' | 'out' | 'unknown' | 'local', location: same }`,
relative to the selected region. Multi-origin prefix with ASNs in different
jurisdictions → `unknown`. Unknown is never counted as outside.

**Aggregation** is computed on demand, never stored: per-operator rows (ASN,
holder, class, jurisdiction country, location country, request count), the two
percentages, unresolved count, no-IP count, IPv6 share, pending count.

### Messages (`utils/messages.ts`)

```ts
// popup → background, one-shot
type Request =
  | { type: 'report:get'; tabId: number }
  | { type: 'lookup:retry'; tabId: number }
  | { type: 'cache:clear' };

// background → popup over a long-lived port while the popup is open
type PortMessage =
  | { type: 'report:update'; report: TabReport }
  | { type: 'report:unsupported'; reason: 'restricted-url' | 'no-data' };
```

The popup gets the tab with `tabs.query({ active: true, currentWindow: true })`
(`id` needs no `tabs` permission), then opens `runtime.connect({ name: 'report' })`.

### Storage

```ts
// storage.session — one key per tab
`tab:${tabId}`: {
  pageUrl: string; pageHost: string; startedAt: number;
  hosts: Record<string, { ips: string[]; count: number }>;  // ips capped per host
  noIpCount: number;   // cached / service worker responses
  errorCount: number;  // onErrorOccurred (blocked, network)
}

// storage.local — cache
prefixCache: Record<string /* CIDR */, {
  originAsns: number[]; geo: { country: string; pct: number }[];
  fetchedAt: number; status: 'ok' | 'error';
}>
asnCache: Record<number, { holder: string | null; regCountry: string | null; fetchedAt: number }>

// storage.sync — settings
settings: { version: 1; region: 'eu27' | 'eea' | 'eea-ch' }
```

TTL: prefix/ASN 7 days, errors ~10 min. Cache capped (~5000 prefixes), oldest
`fetchedAt` evicted first.

## 5. UI (from the Brand book)

**Popup, 380 × 600.**
- Harbour scene, 380 × 136 at the top. Each drawn ship is one operator:
  - ship type = operator class: LNG carrier = hyperscaler, feeder = CDN,
    coaster = hosting, tug = local ISP; `other` uses a generic hull.
  - flag above = jurisdiction; small corner flag = location, only when it
    differs.
  - in the harbour = served from inside the region: up to **5** operators,
    largest first, same scale (2.4 px/unit), staggered waterlines.
  - on the horizon = the **single largest** operator served from outside,
    small, before the rock.
  - everything else is list-only; unresolved requests are never drawn.
  - an operator always gets the same vessel: colour variation derived
    deterministically from the ASN.
  - night: lamp lit with a beam, ships at 60%; fog: grey ships, no flags, two
    mist bands; unsupported: empty harbour.
- Header row (mono): page host · total requests.
- Headline: big **EU jurisdiction %** (Nunito 800, 46 px), smaller **EU
  location %** on the right (700, 26 px).
- Operator list: flag, holder (700), `AS##### · class` (mono), served-from
  flag, request count. Scrolls when long.
- "Unresolved, not counted" row with count.
- Footer (mono): `IPv6 38% · EU-27` and a settings button (`aria-label`).

**States.**
- *Day* / *Night* — `prefers-color-scheme`; palettes in Brand book 02.
- *Looking up* — badge `…`; list shows pending count.
- *Fog* — lookups failing: ships grey, flags gone, nothing counted; retry.
- *Unsupported page* — browser pages (`chrome://`, `about:`, store pages):
  short explanation, no badge.
- *No data* — page loaded before install/reload: "reload the page".

**Badge.** One number: EU-jurisdiction %. Slate `#3B4C55` / white text under
50, sand `#E9B565` / ink text at 50 and above; `…` while looking up, `?` in fog,
nothing on browser pages. Throttled to ~1 update/s per tab.

**Icon.** The lighthouse on its rock (Brand book 05), PNG at 16/32/48/128 in
`public/icon/`.

**Type.** Nunito 500/700/800 for interface, JetBrains Mono 400/500 for
anything you could paste into a terminal (ASNs, hosts, counts).

## 6. Project layout

```
sovereignty-meter/
├─ CLAUDE.md  PLAN.md  README.md  LICENSE
├─ docs/brand/  BRAND.md  tokens.css  source/*.html
├─ wxt.config.ts  tsconfig.json  package.json  package-lock.json  .node-version
├─ entrypoints/
│  ├─ background.ts
│  └─ popup/  index.html  main.ts  scene.ts  style.css
├─ utils/
│  ├─ ip.ts          # parse, normalise, isPrivate, cidrContains
│  ├─ ripestat.ts    # client, guards, queue
│  ├─ cache.ts       # prefix LPM + ASN cache, TTL, eviction
│  ├─ classify.ts    # region lists, classification
│  ├─ operators.ts   # curated ASN → class table
│  ├─ aggregate.ts   # TabState → TabReport
│  ├─ messages.ts
│  └─ storage.ts
├─ tests/            # node:test, pure utils only
├─ public/  icon/  flags/  fonts/   (+ third-party licences)
└─ .github/workflows/release.yml
```

Manifest extras: `browser_specific_settings.gecko.id` =
`sovereignty-meter@rangelov.dev`; `data_collection_permissions` declaring
transmission of browsing-activity data (exact category: check Extension
Workshop).

## 7. Edge cases

| Situation | Handling |
|---|---|
| Browser pages, store, PDF viewer | No events → "unsupported", no badge |
| Page loaded before install/reload | "No data — reload" |
| `fromCache`, service worker, missing `ip` | `noIpCount`, shown separately |
| Private / CGNAT addresses | `local`, no lookup |
| IPv4-mapped IPv6, brackets, case | Normalise before cache keys and comparisons |
| Proxy / VPN | Firefox `proxyInfo`; Chrome heuristic (>80% of distinct hosts on one IP) → warning (nice-to-have) |
| Anycast / CDN | Jurisdiction is primary; location labelled as nearest PoP |
| Multi-origin prefix | Show all ASNs; split jurisdictions → `unknown` |
| BYOIP | Use origin ASN |
| RIPEstat 429 / 5xx / timeout / bad JSON | Backoff, negative cache, fog state, retry button |
| SPA navigation | No new `main_frame` → accumulates; documented limitation |
| bfcache back navigation | Shows last loaded page's data; documented |
| Blocked by ad blocker | `onErrorOccurred` → `errorCount` |
| Prerender tab swap | `tabs.onReplaced` moves state |
| Thousands of requests | Cap IPs per host; counters keep counting; throttle badge |

## 8. Steps

One step ≈ one Conventional Commit. Each ends with typecheck + build passing
and a short note of what Kiril should be able to explain.

0. **Spike** (throwaway branch): background that logs `ip`, `fromCache`,
   `tabId`, `type` for a news site, a Cloudflare site and an AWS site in Chrome
   and Firefox. Record results in **Findings**. Answers: typical number of
   ASNs per page, share of no-IP requests, Chrome vs Firefox differences.
1. Scaffold: WXT vanilla-TS, `imports: false`, strict TS, npm scripts,
   `.node-version`, permissions, gecko id, data-collection declaration.
2. `utils/ip.ts` + tests: parsing, normalisation, private ranges, CIDR match.
3. `utils/classify.ts` + `utils/operators.ts` + tests: region lists,
   classification object, ASN → class table.
4. `utils/ripestat.ts`: client for the four calls, type guards, queue with
   concurrency 4, dedupe, timeout, backoff, `sourceapp`.
5. `utils/cache.ts` + tests: prefix LPM, ASN cache, TTL, eviction, negative
   cache.
6. Background collection: tab state, reset on `main_frame`, `onRemoved`,
   `onReplaced`, debounced `storage.session`.
7. Resolver wiring + `utils/aggregate.ts` + tests.
8. Badge.
9. Messaging: port + one-shot requests, typed.
10. Assets: local fonts, flag SVGs, icons, licences.
11. Popup structure: header, headline, operator list, footer — no scene yet.
12. Popup states: looking up, fog, unsupported, no data; night palette.
13. Harbour scene: `<symbol>` templates, placement, flags, horizon.
14. Settings: region selector in `storage.sync`, recalculates live.
15. Hardening pass: walk the edge-case table in both browsers.
16. CI release workflow: tag → check tag == version → zip → AMO unlisted sign
    → `gh release create` with Chrome zip, signed `.xpi`, sources zip.
17. README: what and why, screenshots + GIF, install, permissions
    justification, privacy, limitations, vision, AI use.

## 9. Status

- [x] Idea, scope, architecture
- [x] Design (Brand book)
- [x] CLAUDE.md, PLAN.md
- [ ] Step 0 — spike

## 10. Findings

_Filled in from the spike and later testing._
