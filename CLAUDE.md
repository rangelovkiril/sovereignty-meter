# CLAUDE.md

Sovereignty Meter — browser extension (WXT, TypeScript) that shows under whose
jurisdiction the infrastructure serving the current page is. School project at
TUES. What it is and how to use it: `README.md`. Design: `docs/brand/`. This
file holds the standing rules.

## How we work

- Claude writes the code; Kiril owns the decisions and reviews every change.
  Work in small, reviewable steps — one concern per step, matching one
  Conventional Commit — not large drops across many files.
- Every line must be explainable at the project defense. Points are lost for
  technology that can't be explained, so prefer platform APIs and plain code
  over libraries and clever abstractions. Boring and readable beats clever.
- After each step, summarise in a few lines what changed and why, and call out
  anything non-obvious (a browser API, a pattern, a config option, a trade-off)
  — the things Kiril should be able to explain if asked.
- Decisions that change scope, architecture, permissions or dependencies are
  Kiril's: propose them, don't make them.
- If unsure how a browser API behaves (especially Chrome vs Firefox), say so
  and propose a quick experiment instead of guessing. Point to MDN or the
  Chrome extension docs.
- Communicate in Bulgarian, directly and technically.

## Commands

```
npm ci               # install exactly from package-lock.json
npm run dev          # Chrome with hot reload
npm run dev:firefox  # Firefox with hot reload
npm run build        # Chrome build → .output/chrome-mv3
npx wxt build -b firefox  # Firefox build → .output/firefox-mv2
npm run zip          # Chrome zip
npm run zip:firefox  # Firefox zip + sources zip
npm run typecheck    # tsc --noEmit
npm test             # node:test, pure utils in tests/
```

Node: the version pinned in `.node-version`. npm only — no bun, pnpm or yarn.

Before calling a change done: `npm run typecheck`, `npm test` and both
builds pass. If `wxt.config.ts` changed, inspect `.output/*/manifest.json`.

## Layout

```
entrypoints/background.ts   listeners only; logic lives in utils/
entrypoints/popup/          index.html (skeleton + scene SVG), main, render, scene, settings, dom
utils/network/              ip (Ip objects), ripestat (client, guards, limiter), in-flight
utils/lookup/               cache (pure), resolver (caches ↔ storage.local, RIPEstat)
utils/tabs/                 tab-state (pure), tab-store (storage.session), report, tab-refresh, popup-port
utils/rules/                classify, operators, aggregate (pure)
utils/ui/                   badge, harbour, format (pure)
utils/settings/             settings (pure), settings-store (storage.sync)
utils/                      config (tunables), messages, log, guards
tests/                      node:test for the pure modules
```

## Code

- Import `utils` through `#/utils/…` (`package.json` `"imports"`), siblings
  relatively. Not `@/`: Node, which runs the tests, does not know it.
- Pure modules take their inputs (including `now`) as parameters and are
  tested; browser and network code stays out of them.
- Functional style: `map`/`filter`/`flatMap`/`reduce`, iterator helpers on
  `Map`/`Set`, `Map.groupBy`, `toSorted`. No `for`/`while`.
- IPs are parsed once on the way in and passed as `Ip` objects; canonical
  strings only as map/storage keys and in URLs.
- Tunable numbers (timeouts, TTLs, limits, throttles) live in `utils/config.ts`.
- Comments only where the code cannot say it (a browser quirk, a race, a
  non-obvious rule). No narrating comments, no file headers.
- Prefer `?.`/`??` and truthiness for objects; keep explicit `=== null` where
  0 or `''` are valid values.

## Hard rules

**Dependencies**
- No new dependencies (runtime or dev) without explicit approval. Current set:
  runtime `ipaddr.js`; dev `wxt`, `typescript`, `@types/node`.
- No UI framework. The popup is vanilla TypeScript + DOM + plain CSS.
- WXT auto-imports are disabled (`imports: false`). Always import explicitly.
- No formatter or linter dependency; follow the existing style.

**Permissions**
- The manifest permissions are exactly: `webRequest`, `storage`, host
  `<all_urls>`. Never add others (`tabs`, `webNavigation`, `scripting`,
  `cookies`, `webRequestBlocking`, `unlimitedStorage`, …) without discussion.
- `tabs` and `scripting` in the dev manifest come from WXT hot reload — ignore
  them, they are not in production builds.
- Firefox `browser_specific_settings.gecko.data_collection_permissions` must
  stay truthful: the extension transmits server IPs of visited pages to
  RIPEstat.
- Minimum browsers: Chrome 122 (iterator helpers, Set methods), Firefox 140
  (built-in data collection consent). Raising them is a discussion.

**Privacy and network**
- The only external service is `stat.ripe.net`. Send only IPs, prefixes and
  ASNs — never URLs, hostnames or page titles.
- Every RIPEstat request carries the `sourceapp` parameter.
- At most 4 concurrent RIPEstat requests (their limit is 8 per IP). Deduplicate
  in-flight lookups; timeout + backoff on errors.
- Resolve from the local prefix cache before calling the API.

**Correctness**
- Unknown is never counted as non-EU. Unknown, local and "no IP" are their own
  categories.
- Classification is an object with axes (`jurisdiction`, `location`), not a
  single boolean — future axes must fit without a rewrite.
- Jurisdiction comes from the origin ASN, not from the prefix holder.

**Extension mechanics**
- Register all background listeners synchronously inside `main()` — the
  service worker must find them when it is woken by an event.
- In-memory state is only a cache; `storage.session` is the source of truth
  for per-tab data. Debounce writes.
- Messages are JSON-serializable (no Map, Set, class instances). Their types
  live in `utils/messages.ts` as a discriminated union.

**Security**
- Never insert external data into the DOM via `innerHTML`. Holder names and
  everything else from RIPEstat go in through `textContent`.
- No `eval`, no remotely loaded code.
- Validate every API response with type guards. Treat it as `unknown` until
  checked.

**TypeScript**
- `strict` mode. No `any` — use `unknown` and narrow.

**Do not touch** `.output/`, `.wxt/`, `node_modules/` — they are generated.

## Git and releases

- Conventional Commits, subject line only. No body, no trailers — no
  `Co-Authored-By`, no "Generated with".
- Do not commit or push unless asked. Commits and tags are SSH-signed.
- Never rewrite commit dates.
- Release: bump `version` in `package.json`, then push a signed tag `vX.Y.Z`.
  `release.yml` checks tag = version, runs checks and the Trivy gate, waits for
  approval in the `release` environment, signs the Firefox build with
  `web-ext sign --channel unlisted` and creates the GitHub release. AMO keys
  are secrets of that environment only.
- CI actions are pinned by commit SHA with least-privilege `permissions`.

## AI use

This project openly uses Claude for design, review and explanations. This file
is part of the repository on purpose.
