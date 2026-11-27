# CLAUDE.md

Sovereignty Meter — browser extension (WXT, TypeScript) that shows under whose
jurisdiction the infrastructure serving the current page is. School project at
TUES. The plan, architecture and current status live in `PLAN.md`; this file
holds the standing rules.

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
npm run build        # production build → .output/
npm run zip          # Chrome zip
npm run zip:firefox  # Firefox zip + sources zip
npm run typecheck    # tsc --noEmit
npm test             # node:test, pure utils in tests/
```

Node: the version pinned in `.node-version`. npm only — no bun, pnpm or yarn.

Before calling a change done: `npm run typecheck`, `npm test` and
`npm run build` pass. If
`wxt.config.ts` changed, inspect `.output/*/manifest.json`.

## Hard rules

**Dependencies**
- No new dependencies (runtime or dev) without explicit approval. Current set:
  runtime `ipaddr.js`; dev `wxt`, `typescript`, `@types/node`.
- No UI framework. The popup is vanilla TypeScript + DOM + plain CSS.
- WXT auto-imports are disabled (`imports: false`). Always import explicitly.

**Permissions**
- The manifest permissions are exactly: `webRequest`, `storage`, host
  `<all_urls>`. Never add others (`tabs`, `webNavigation`, `scripting`,
  `cookies`, `webRequestBlocking`, `unlimitedStorage`, …) without discussion.
- `tabs` and `scripting` in the dev manifest come from WXT hot reload — ignore
  them, they are not in production builds.
- Firefox `browser_specific_settings.gecko.data_collection_permissions` must
  stay truthful: the extension transmits server IPs of visited pages to
  RIPEstat.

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

## Git

- Conventional Commits, subject line only. No body, no trailers — no
  `Co-Authored-By`, no "Generated with".
- Do not commit or push unless asked.

## AI use

This project openly uses Claude for design, review and explanations. This file
is part of the repository on purpose.
