# Sovereignty Meter — brand

Text export of the Brand book (Claude Design canvas "Sovereignty Meter —
посоки", page Brand book). Tokens are in `tokens.css`; the original artboards
are in `source/` as reference HTML (geometry of the scene, ships and icon can
be lifted from them; `/_blob/` images and `support.js` don't resolve outside
the canvas — flags come from flag-icons anyway).

## 01 · Concept — the harbour

Sovereignty Meter watches which networks deliver the page and asks two
questions: under whose law is each operator, and where do its servers stand?
The harbour shows the gap without a lecture: ships moored in a European
harbour, flying other countries' flags.

**Reading the harbour**

| Element | Meaning |
|---|---|
| Ship type | Operator class: LNG carrier = hyperscaler, coaster = hosting, feeder = CDN, tug = local ISP |
| Flag above | Jurisdiction: country where the AS holder is registered |
| Small corner flag | Server location, only when it differs from jurisdiction |
| In the harbour | Served from inside the EU. On the horizon: served from outside |
| Left to right | Request count, largest first |
| Fog | Lookups failing: ships grey, flags gone, nothing counted |
| Night | Dark theme, from `prefers-color-scheme` |

**Principles**
- *Little language, a lot said.* Shapes, flags and positions carry meaning;
  text is for numbers and names only.
- *Unknown is never "outside".* Unresolved requests are listed, never drawn,
  never counted against the EU.
- *Detail where the meaning is.* Flags are real and the sharpest thing in the
  scene; the background is soft.
- *Sovereignty is built.* Curiosity, not alarm.
- *Flat, Twemoji grammar.* 36-unit grid, flat fills, thin inner lines, no
  outlines.

## 02 · Colour and type

See `tokens.css` for every value. Groups: scene day, scene night, fleet,
interface (day/night), badge.

- **Nunito** — interface. 800 headline numbers, 700 operator names, 500 text.
- **JetBrains Mono** — data: anything you could paste into a terminal (AS
  numbers, hosts, counts, footer percentages).
- Both bundled locally as woff2 (OFL). Never loaded from Google Fonts.

## 03 · Fleet

| Ship | Class | Look |
|---|---|---|
| LNG carrier | Hyperscaler | Biggest hull; three tank domes, bridge aft |
| Coaster | Hosting | Hatches, upright bridge, a crane |
| Feeder | CDN | Small container ship, stacked containers |
| Tug | Local ISP | Short, tyres along the hull |
| (generic) | Other | Not drawn in the brand book — reuse coaster hull in neutral colours |

**Construction:** 36-unit grid, waterline at 20. Flat fills, no outlines. 3–4
colours per ship from the fleet palette; type decides the scheme. Inner lines
0.12–0.16 units for decks, window frames, railings. Freeboard ≈ 2.5 units,
two-deck bridges, curved stem, counter stern. Ships are generated from
parameters, so **an operator always gets the same vessel** (derive variation
deterministically from the ASN).

**Flags** float above the ship as markers, never on masts. Example: Cloudflare
— registered in the US, served from Bulgaria → US flag with a small BG flag in
the corner. Hetzner — German on both counts → one flag. Flags keep a minimum
size when ships shrink. Source: flag-icons (MIT), 4×3.

## 04 · Scene (380 × 136)

**Composition**
- Up to **five** operators served from inside the EU are moored, largest
  first, all at the same scale (2.4 px per unit).
- Waterlines shift by −2.5, +2.5, −1, +3.5, −2 px so the row breathes; ships
  are drawn back to front.
- The **largest operator served from outside** the EU rides small on the
  horizon, before the rock.
- Each ship sinks into its own strip of water; nothing else is dimmed.
- Everything beyond that lives in the list, not on the water.

**Anatomy:** sky, far range with snow caps, near ridge — static, one SVG.
Lighthouse on a flat stone bed at the right edge, cropped on purpose. Ships and
flags generated per page.

**States reuse the scene**
- *Night:* lamp lit, throws a beam; ships dim to 60%.
- *Fog* (RIPEstat unreachable): grey ships, no flags, two mist bands.
- *Empty harbour:* pages not served from anywhere (`chrome://`, new tab).

## Popup (380 × 600)

Top to bottom: scene · header (mono: host, "87 requests") · headline (big
**31% EU jurisdiction**, smaller **91% EU location** right) · list header
"Operator" / "Served from · Requests" · rows (jurisdiction flag 20 px, holder
700, `AS13335 · CDN` mono, location flag 16 px, count mono) · "Unresolved, not
counted N" · footer (mono `IPv6 38% · EU-27`, settings icon button 32 px).

**Copy for states**
- Fog — header "N waiting"; title **Fog over the harbour**; "RIPEstat isn't
  answering, so we can't see whose flags these ships fly. Nothing is counted
  until the fog lifts."; button **Retry**.
- Unsupported — header shows the URL and "browser page"; title **No ships call
  here**; "Browser pages aren't served from anywhere. Open a website and its
  fleet will sail in."

## 05 · Icon and badge

**Icon:** the lighthouse on its rock with a short beam (option A of five). No
tile — it stands on the toolbar like it stands on the shore. Sizes 16/32/48/128;
works on light and dark toolbars.

**Badge:** one number — EU-jurisdiction %. The number is the meaning; colour
only reinforces it.

| State | Badge |
|---|---|
| < 50 % | slate `#3B4C55`, white text |
| ≥ 50 % | sand `#E9B565`, ink text |
| Looking up | `…` on `#4E5E66` |
| Fog | `?` on `#4E5E66` |
| Browser pages | no badge |

## Rejected logo options (for the record)

B Plimsoll line · C signal flags S+M · D safe-water buoy · E harbour mouth
from above. Kept in `source/BB-Logos.html`.
