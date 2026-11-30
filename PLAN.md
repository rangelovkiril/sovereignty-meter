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
| Secondary axis | Location = RIPEstat `maxmind-geo-lite`, queried per IP, cached by the sub-prefix it returns | Shown, but labelled as distorted by anycast; per-IP gives one country instead of a mixed list for a big BGP prefix; `"?"` → unknown |
| Holder name | Drop the first word of `as-overview` `holder` (the AS name) and a following `-`; lone word kept; raw value cached | ARIN/APNIC: `"CLOUDFLARENET - Cloudflare, Inc."`, RIPE NCC: `"HETZNER-AS Hetzner Online GmbH"` — both give the holder. Parsing at display time keeps the cache valid if the rule changes |
| Operator class | Curated table, ~36 common ASNs → class; else `other`. "Local ISP" = Bulgarian access providers for now | RIPEstat has no such field; honest and explainable |
| Flags | flag-icons 7.6 SVGs (4×3), ISO countries only (249 files, ~1.6 MB) in `public/flags/<cc>.svg`, MIT licence in `public/licenses/` | Assets, not code; emoji flags don't render on Windows. Checked: no scripts, no remote references |
| Fonts | Nunito + JetBrains Mono as local variable woff2 (OFL, via Fontsource 5.3), subsets latin + latin-ext; `@font-face` in `entrypoints/popup/fonts.css` | Loading Google Fonts from a sovereignty tool would be an own goal. Variable: one file per subset covers all weights; latin-ext for holder names like "Réseaux". UI copy is English and hosts arrive as punycode, so no Cyrillic |
| Scene rendering | Static scene + ship templates as inline SVG in popup HTML (templates are `<g>` in `<defs>`, lifted from the mock-ups); `utils/harbour.ts` computes placement (pure, tested), `scene.ts` places `<use>` + water strip + flag `<image>`; colours via CSS classes and custom properties (`--hull`, `--boot` per ship), so one drawing serves day, night and fog | Little code, no `innerHTML`, easy to explain. `<g>` rather than `<symbol>`: a symbol is its own viewport and needs a size/viewBox on every `<use>` |
| Tests | Node's built-in `node:test` for pure utils, run on the `.ts` sources (Node strips types; `erasableSyntaxOnly` keeps them strippable) | No test framework dependency |
| IP parsing | `ipaddr.js`, wrapped by `utils/ip.ts` (nothing else imports it) | Maintained against the RFCs, no dependencies, widely trusted; hand-written parsers and regexes are a maintenance liability. The wrapper adds strict input (four-part decimal IPv4, no zone ids), IPv4-mapped → IPv4, and our list of local ranges |
| Supply chain | Trivy scan in CI before release | The extension ships to anyone who installs it; dependencies are scanned, not just trusted |
| CI | `ci.yml` on every push/PR (typecheck, tests, both builds; Trivy → SARIF in the Security tab); `release.yml` on tag `vX.Y.Z` (tag = package.json version, checks, Trivy gate on HIGH/CRITICAL, zips, `web-ext sign --channel unlisted`, `gh release create`). Actions pinned by commit SHA; least-privilege `permissions`; AMO keys as secrets `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` in the `release` environment (only `v*` tags, required reviewer: Kiril). Rulesets: `main` cannot be deleted or force-pushed; `v*` tags cannot be deleted or moved | Errors show up on push, not at release; findings land where GitHub shows them; a moved tag cannot swap the code we run. `web-ext` (Mozilla's official tool, run via `npx` at a pinned version, not a project dependency) is the one that returns the signed `.xpi` |
| Node types | `@types/node` in the single tsconfig | Needed for `node:test`/`node:assert`. Cannot be isolated to tests: WXT's types import Vite, whose types reference `node`, so Node globals are visible in extension code too — don't use them there |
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
rehydrated lazily on wake. State is created only on a `main_frame` request;
events for a tab without state are ignored ("no data, reload").
`tabs.onRemoved` deletes state; `tabs.onReplaced` (Chrome prerender) drops the
removed tab's state — the added tab shows a different page, so moving it would
show wrong data (verify in step 15). Requests with `tabId === -1` are ignored.

**Resolver.** Parse the IP once (IPv4-mapped IPv6 → IPv4, any hex case; no brackets or zone ids — browsers send neither) and pass the parsed object along; strings only as cache keys and in URLs. Private ranges
(RFC1918, `127/8`, `::1`, `fc00::/7`, `169.254/16`, `100.64/10`) → `local`, no
lookup. Otherwise longest-prefix match against the cached prefixes: generate
every prefix containing the IP, longest first (/32…/0, /128…/0), and look
each up as a key — keys are canonical CIDRs, so at most 33/129 lookups
whatever the cache size; a fresh answer beats a fresh failure — once in `prefixCache` for origin
ASNs, once in `geoCache` for location. On a miss:

| Call | Resource | Gives | Cached by |
|---|---|---|---|
| `network-info` | IP | prefix, origin ASN(s) | prefix |
| `as-overview` | ASN | holder name | ASN |
| `rir-stats-country` | ASN | registration country (jurisdiction) | ASN |
| `maxmind-geo-lite` | IP | location country (`"?"` → unknown) + sub-prefix it applies to | that sub-prefix |

In-flight lookups are deduplicated with `Map<string, Promise>`. Timeout 8 s
(`AbortSignal.timeout`), two retries with exponential backoff on 429/5xx,
negative cache ~10 min (a failed `network-info` has no prefix, so it is
stored under the IP's own /32 or /128). Every response is validated with
type guards.

**Classification** per request:
`{ jurisdiction: 'in' | 'out' | 'unknown', location: same }` (local addresses
never reach classification; they are counted as their own category),
relative to the selected region. Multi-origin prefix: if every origin ASN's
country lands on the same side (all in / all out), that is the verdict;
any disagreement or missing country → `unknown`. Non-country codes (`EU`,
`AP`, `ZZ`, MaxMind `?`) → `unknown`. Unknown is never counted as outside.

**Aggregation** is computed on demand, never stored: per-operator rows (ASN,
holder, class, jurisdiction country, location country, request count), the two
percentages, unresolved count, no-IP count, IPv6 share, pending count.
- A request without an IP counts for the IP its host used most in the same
  tab ("inherited", shown as a count); hosts never seen with an IP stay no-IP.
- One row per *set* of origin ASNs, so a multi-origin prefix is its own row
  with one well-defined jurisdiction; location = country of most requests.
- Percentages are request-weighted: in / (in + out). Unknown, local, pending
  and no-IP stay out of the denominator; null when nothing is known.

### Messages (`utils/messages.ts`)

Everything goes over one long-lived port the popup opens; no one-shot
messages (returning a Promise from `onMessage` differs between Chrome and
Firefox, and one channel means no ordering issues between the first report
and updates).

```ts
// popup → background
type PopupMessage =
  | { type: 'report:watch'; tabId: number }  // report now, then on every change
  | { type: 'lookup:retry' }                 // forget failures, ask again
  | { type: 'cache:clear' };

// background → popup
type BackgroundMessage =
  | { type: 'report:update'; report: TabReport }
  | { type: 'report:unsupported'; reason: 'restricted-url' | 'no-data' };
```

The popup gets the tab with `tabs.query({ active: true, currentWindow: true })`
(`id` needs no `tabs` permission), opens `runtime.connect({ name: 'report' })`
and sends `report:watch`. The background accepts only ports whose
`sender.id` is ours, validates every message, and pushes updates through the
same throttled refresh as the badge. The reason for no data is decided in the
background: `tabs.get(tabId).url` is only present for pages our host
permission covers, so no URL = browser page; a visible URL = loaded before us
("reload"), except extension stores (listed hosts). If Chrome stops the service
worker, the port disconnects: the popup must reconnect (step 11).

### Storage

```ts
// storage.session — one key per tab
`tab:${tabId}`: {
  pageHost: string; startedAt: number;
  requests: [host: string, ip: string, count: number][];  // per (host, IP) pair
  noIp: [host: string, count: number][];  // cached / service worker, per host
  errorCount: number;  // onErrorOccurred (blocked, network)
}
// In memory the rows are Map<host, Map<ip, count>>: hosts come from the web,
// and a plain-object key "__proto__" would be prototype pollution.

// storage.local — cache
prefixCache: Record<string /* BGP prefix, CIDR */, {
  originAsns: number[]; fetchedAt: number; status: 'ok' | 'error';
}>
geoCache: Record<string /* maxmind sub-prefix, CIDR */, {
  country: string | null; fetchedAt: number; status: 'ok' | 'error';
}>
asnCache: Record<string /* ASN */, {
  holder: string | null /* raw */; regCountry: string | null;
  fetchedAt: number; status: 'ok' | 'error';  // one status for both calls
}>

// storage.sync — settings
settings: { version: 1; region: 'eu27' | 'eea' | 'eea-ch' }
// Invalid or missing → EU-27. The popup writes it directly; the background
// sees storage.onChanged and refreshes every tab (badge + open popup), so no
// message type is needed. The settings view also has "Clear cached lookups"
// (cache:clear).
```

TTL: prefix/geo/ASN 7 days, errors ~10 min. Prefix and geo caches capped
(~5000 entries each), oldest `fetchedAt` evicted first. Loaded once per
background lifetime, validated entry by entry (invalid → dropped, refetched),
pruned and saved debounced (~2 s). An IP is `pending` until its prefix,
location and every origin ASN have an entry. A failed prefix or ASN lookup
makes the IP `failed` (jurisdiction lost to an outage: counts for fog and
retry); a failed location only blanks that field. (Found on instagram.com:
Meta's ASN lookup failed, its 101 requests went to "unresolved" and the
headline showed 100% EU from A1 alone.)

## 5. UI (from the Brand book)

**Popup, 380 × 600.**
- Harbour scene, 380 × 136 at the top. Each drawn ship is one operator:
  - ship type = operator class: LNG carrier = hyperscaler, feeder = CDN,
    coaster = hosting, tug = local ISP; `other` uses a generic hull.
  - flag above = jurisdiction; small corner flag = location, only when it
    differs.
  - the **five largest** operators are moored, largest first from the left,
    wherever they are served from: the flags say jurisdiction and location, so
    position carries no meaning. (Deviation from the Brand book, which put the
    largest foreign operator small on the horizon — that hid the biggest
    operator of most pages, and unknown locations left Cloudflare sites empty.)
    Five use the Brand book's 2.4 px/unit; fewer get bigger (up to 4), spread
    evenly, waterline fixed so they grow upwards.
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
- "Unresolved, not counted" row with count, always shown. Below it, only
  when non-zero: "Local network, not counted", "No server IP, not counted",
  "Cached, counted for their host" (inherited) — not in the mock-up, added so
  every request is accounted for.
- Footer (mono): `IPv6 38% · EU-27` and a settings button (`aria-label`).

**States.**
- *Day* / *Night* — `prefers-color-scheme`; palettes in Brand book 02.
- *Looking up* — badge `…`; list shows a "Looking up, not counted yet" row.
- *Fog* — same rule as the badge (`isFog` in `badge.ts`); header "N waiting",
  Brand book copy, **Retry** → `lookup:retry`. The background always answers a
  retry with a fresh report, so the button never stays on "Retrying…".
- *Unsupported page* — browser pages (`chrome://`, `about:`, store pages):
  "No ships call here", no badge. No URL in the header: without `tabs` the
  browser doesn't give it to us.
- *No data* — page loaded before install/reload: "Reload to see the fleet",
  button **Reload page** → `tabs.reload(tabId)` (no permission needed); the new
  report arrives over the port.
- The popup stays 380 × 600 in every state (the state mock-ups are 420 high),
  so it never resizes in front of the user.

**Badge.** One number: EU-jurisdiction %. Slate `#3B4C55` / white text under
50, sand `#E9B565` / ink text at 50 and above (by the rounded number); `…`
while looking up, `?` in fog, nothing on browser pages. Throttled to ~1
update/s per tab (immediate, then one trailing update).
- *Fog:* failed lookups ≥ 50 % of public requests (with an IP, not local).
  Below that the number stands on the resolved part and the popup lists the
  unresolved count. A failed lookup (RIPEstat error) is not the same as an
  unknown jurisdiction (`EU` code, unannounced prefix): only failures count.
- *Looking up:* anything pending. *Nothing pending, nothing known:* `?`.
- *No badge* when there is nothing public to measure: only local addresses or
  no IPs (e.g. an app on localhost).

**Icon.** The lighthouse on its rock (Brand book 05), PNG at 16/32/48/128 in
`public/icon/`.

**Type.** Nunito 500/700/800 for interface, JetBrains Mono 400/500 for
anything you could paste into a terminal (ASNs, hosts, counts).

## 6. Project layout

```
sovereignty-meter/
├─ CLAUDE.md  PLAN.md  README.md  LICENSE
├─ docs/brand/  BRAND.md  tokens.css  icon.svg  source/*.html
├─ scripts/build-icons.sh   # icon.svg → public/icon/*.png (needs resvg)
├─ wxt.config.ts  tsconfig.json  package.json  package-lock.json  .node-version
├─ entrypoints/
│  ├─ background.ts
│  └─ popup/  index.html  main.ts  render.ts  scene.ts  settings.ts  dom.ts  style.css  fonts.css
├─ utils/            # imported as '#/utils/…' (package.json "imports"; works in Node tests, tsc and Vite)
│  ├─ network/   ip.ts (Ip objects, masks), ripestat.ts (client, guards, limiter), in-flight.ts
│  ├─ lookup/    cache.ts (LPM, TTL, pruning; pure), resolver.ts (caches ↔ storage.local, RIPEstat on a miss)
│  ├─ tabs/      tab-state.ts (pure), tab-store.ts (storage.session), report.ts, tab-refresh.ts, popup-port.ts
│  ├─ rules/     classify.ts, operators.ts, aggregate.ts (all pure)
│  ├─ ui/        badge.ts, harbour.ts, format.ts (all pure)
│  ├─ settings/  settings.ts (pure), settings-store.ts (storage.sync)
│  └─ config.ts  messages.ts  log.ts  guards.ts
├─ tests/            # node:test, pure utils only
├─ public/  icon/  flags/  fonts/  licenses/
└─ .github/workflows/  ci.yml  release.yml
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
| `fromCache`, service worker, missing `ip` | Inherit the host's known IP in the tab; otherwise no-IP, shown separately |
| Private / CGNAT addresses | `local`, no lookup |
| IPv4-mapped IPv6, case | Parsed once; canonical text only for keys |
| Proxy / VPN | Firefox `proxyInfo`; Chrome heuristic (>80% of distinct hosts on one IP) → warning (nice-to-have) |
| Anycast / CDN | Jurisdiction is primary; location labelled as nearest PoP |
| Multi-origin prefix | Show all ASNs; split jurisdictions → `unknown` |
| BYOIP | Use origin ASN |
| RIPEstat 429 / 5xx / timeout / bad JSON | Backoff, negative cache, fog state, retry button |
| SPA navigation | No new `main_frame` → accumulates; documented limitation |
| bfcache back navigation | Shows last loaded page's data; documented |
| Blocked by ad blocker | `onErrorOccurred` → `errorCount` |
| Chrome: navigation to a browser page | No webRequest event, so the old badge may stay (Firefox resets tab badges on navigation). Verify; fix in step 15 |
| Prerender tab swap | `tabs.onReplaced` drops the removed tab's state; verify Chrome's prerender `tabId` behaviour |
| Thousands of requests | One counter per (host, IP) pair, so size grows with distinct pairs, not requests; no cap yet (revisit in step 15); throttle badge |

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
10. Assets: local fonts, flag SVGs, icons, licences (including bundled
    `ipaddr.js`, MIT).
11. Popup structure: header, headline, operator list, footer — no scene yet.
12. Popup states: looking up, fog, unsupported, no data; night palette.
13. Harbour scene: `<symbol>` templates, placement, flags, horizon.
14. Settings: region selector in `storage.sync`, recalculates live.
15. Hardening pass: walk the edge-case table in both browsers.
16. CI release workflow: tag → check tag == version → Trivy scan → zip → AMO unlisted sign
    → `gh release create` with Chrome zip, signed `.xpi`, sources zip.
17. README: what and why, screenshots + GIF, install, permissions
    justification, privacy, limitations, vision, AI use.

## 9. Status

- [x] Idea, scope, architecture
- [x] Design (Brand book)
- [x] CLAUDE.md, PLAN.md
- [x] Step 0 — spike (Firefox only; Chrome and ASN counts deferred)
- [x] Step 1 — scaffold
- [x] Step 2 — `utils/ip.ts`
- [x] Step 3 — classification, operators
- [x] Step 4 — RIPEstat client
- [x] Step 5 — cache (pure functions; loading/saving comes with step 6–7)
- [x] Step 6 — background collection
- [x] Step 7 — resolver wiring, aggregation
- [x] Step 8 — badge
- [x] Step 9 — messaging
- [x] Step 10 — assets
- [x] Step 11 — popup structure
- [x] Step 12 — popup states
- [x] Step 13 — harbour scene
- [x] Step 14 — settings
- [ ] Step 15 — hardening (partly: Chrome checks done in step 14 testing)

## 10. Findings

_Filled in from the spike and later testing._

### Spike, 2026-11-27 — webRequest (Zen, Firefox 160 base, MV2)

Sites: dnevnik.bg, youtube.com, aws-community-day.bg, dash.cloudflare.com,
ripe93.ripe.net. Not run: Chrome, and `network-info` per page (so ASNs per
page are not measured yet). Zen may block trackers on its own; vanilla
Firefox could differ.

- **Firefox sends `ip: null`** for cached responses, while the (Chrome-based)
  types say `ip?: string`. Treat browser-provided fields as `unknown` and
  narrow with `typeof`; found when step 6 crashed on `null.trim()`.
- **No IP ⇒ from cache.** `!ip && !fromCache` never happened. The reverse does
  not hold: some `fromCache` responses still carry `ip` (dnevnik 18 of 45).
- **No-IP share is large on repeat visits:** dnevnik 27/57, youtube 13/38;
  1/22 on a mostly fresh load. The "no IP" category will be visible in the UI.
  **Decided:** a no-IP request inherits its host's most used IP in the same
  tab (see Aggregation).
- **Step 6 in Firefox, classroom.google.com:** 35 requests with an IP (10
  hosts, 10 IPs) vs 73 without — 68% no-IP (cache + the app's service
  worker), plus 17 errors. `storage.session` works in MV2.
- **Few distinct IPs per page:** 1–5 (3–7 hosts) on the tested sites, so
  lookups are cheap and the cache will absorb most.
- **IPv6: 0 everywhere**, probably because the test network has none. Test the
  IPv6 share on a v6 network.
- **`tabId === -1`: 105 requests** over the session (browser internals) —
  ignoring them is right.
- **youtube.com: `main_frame` never reached `onCompleted`** (navigation seen in
  `onBeforeRequest`). Likely served by the site's service worker or aborted.
  Reset must hang off `onBeforeRequest`, as planned, not `onCompleted`.
- **Errors are almost all `NS_ERROR_ABORT`** (plus `NS_BINDING_ABORTED`).
  Unverified whether Firefox distinguishes "blocked by an extension" from
  "aborted by the page"; Chrome has `net::ERR_BLOCKED_BY_CLIENT`.
- **Firefox-only fields:** `thirdParty`, `proxyInfo`, `urlClassification`,
  `frameAncestors`, `cookieStoreId`. `thirdParty` and `proxyInfo` cover
  nice-to-haves 1 and 4 in Firefox; Chrome needs its own approach.

### The headline example, 2026-11-28 (Firefox, step 11)

instagram.com: **100% EU location, 36% EU jurisdiction.** Facebook, Inc.
(AS32934, US) 80 requests and A1 Bulgaria (AS8717, BG) 45 — Meta's cache
servers inside A1's network, so their origin AS is A1's. Every server is in
Bulgaria; most of the traffic is under US jurisdiction. Use it in the README
and at the defence.

### Build

- **WXT `zip.includeSources` replaces the default `["**/*"]`**, it does not add
  to it. From step 1 to step 10 the Firefox sources zip held only
  `.node-version`; found while checking that assets reach it. Now
  `['**/*', '.node-version']`. Check the zip's contents, not just one file.
- **WXT does not translate `action` → `browser_action` for MV2**: keys set in
  `manifest` go through as written, so per-version keys are chosen by
  `manifestVersion`.

### RIPEstat response shapes (probed with AS13335, 1.1.1.0/24, 104.16.0.0/13)

- `network-info`: `data: { asns: string[], prefix: string }` — **ASNs are
  strings**. IPv6 works. IPv4-mapped IPv6 is converted server-side (with an
  info message); we still normalise ourselves for cache keys.
- `as-overview`: `data.holder` is `"<AS name> - <holder>"` for ARIN/APNIC
  (`"CLOUDFLARENET - Cloudflare, Inc."`) but `"<AS name> <holder>"` for RIPE
  NCC (`"HETZNER-AS Hetzner Online GmbH"`). `data.block.desc` names the RIR;
  `data.announced` is false for dead ASNs (Edgecast 15133, Limelight 22822).
- `rir-stats-country`: `data.located_resources[0].location` = `"US"`, `"BG"`.
- `maxmind-geo-lite`: `data.located_resources[].locations[]` with `country`,
  `covered_percentage`, `resources` (sub-prefixes). **Unknown country is
  `"?"`** — e.g. 1.1.1.0/24 is 100% `"?"`, so anycast often yields *unknown*
  location, not just a distorted one. Querying a big prefix returns a long
  mixed list (104.16.0.0/13: 62% `"?"`, rest split); querying a **single IP**
  returns one location plus the sub-prefix it applies to (104.22.2.1 →
  US, `104.22.2.0/23`). **Decided:** query geo per IP and cache by that
  sub-prefix (see Decisions, Storage).
- The MaxMind sub-prefix is not always inside the BGP prefix: 193.0.6.139 is
  in BGP `193.0.0.0/21` but geo `193.0.0.0/20`. Another reason for two
  separate caches.
