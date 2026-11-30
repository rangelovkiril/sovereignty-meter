// Where each ship goes in the 380 × 136 scene. Pure; scene.ts draws it.
// Ships are drawn in their own units (36 wide, waterline at 19.75) and placed
// with translate + scale.

import type { OperatorRow } from './aggregate.ts';
import { HARBOUR } from './config.ts';
import type { OperatorClass } from './operators.ts';

export type ShipKind = 'lng' | 'feeder' | 'coaster' | 'tug';

/** `other` reuses the coaster, in neutral paint. */
const KIND: Readonly<Record<OperatorClass, ShipKind>> = {
  hyperscaler: 'lng',
  cdn: 'feeder',
  hosting: 'coaster',
  'local-isp': 'tug',
  other: 'coaster',
};

/** Hull extent and flag height, in ship units (from the mock-ups). */
const SHAPE: Readonly<Record<ShipKind, { left: number; right: number; flagTop: number }>> = {
  lng: { left: 7, right: 29, flagTop: 7 },
  feeder: { left: 9, right: 27, flagTop: 7.5 },
  coaster: { left: 8.5, right: 27.5, flagTop: 6.7 },
  tug: { left: 11.5, right: 24.5, flagTop: 6.2 },
};

const SHIP_CENTRE = 18; // units
const WATERLINE = 19.75; // units
const WIDEST_HULL = 22; // units, the LNG carrier

const ROW_LEFT = 8; // px
const ROW_RIGHT = 296; // px, before the rock
const ROW_WATERLINE = 121.4; // px, as in the mock-up
const WATERLINE_SHIFT = [-2.5, 2.5, -1, 3.5, -2]; // px, so the row breathes
const SCENE_HEIGHT = 136;

/** Hull / boot-topping pairs from the fleet palette (Brand book 03). */
const PAINT: readonly (readonly [string, string])[] = [
  ['#B5BF95', '#C9735E'], // sage / terracotta
  ['#C9735E', '#3B4C55'], // terracotta / slate
  ['#3B4C55', '#C9735E'], // slate / terracotta
  ['#6E9AA8', '#2A363D'], // steel blue / deep
  ['#E9B565', '#3B4C55'], // sand / slate
];
const NEUTRAL_PAINT = ['#9AA3A0', '#5E6E6A'] as const; // `other`

export interface Flag {
  country: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ShipPlacement {
  asn: number;
  kind: ShipKind;
  x: number; // translate(x y) scale(scale)
  y: number;
  scale: number;
  hull: string;
  boot: string;
  water: { x: number; y: number; width: number; height: number }; // the strip it sinks into
  flags: Flag[]; // jurisdiction, then location if it differs
}

/** Derived from the ASN: the same operator always gets the same paint. */
export function paintFor(asn: number, operatorClass: OperatorClass): readonly [string, string] {
  if (operatorClass === 'other') return NEUTRAL_PAINT;
  return PAINT[asn % PAINT.length] ?? NEUTRAL_PAINT;
}

const slotWidth = (count: number) => (ROW_RIGHT - ROW_LEFT) / Math.max(count, 1);

/** Five ships use the Brand book's 2.4 px/unit; fewer get bigger, while the widest hull fits its slot. */
export function harbourScale(count: number): number {
  if (count >= HARBOUR.maxShips) return 2.4;
  return Math.min(HARBOUR.maxScale, (slotWidth(count) - 6) / WIDEST_HULL);
}

function place(row: OperatorRow, centre: number, y: number, scale: number): ShipPlacement {
  const kind = KIND[row.operatorClass];
  const shape = SHAPE[kind];
  const [hull, boot] = paintFor(row.asn, row.operatorClass);
  const x = centre - SHIP_CENTRE * scale;

  const waterY = y + WATERLINE * scale;
  const water = {
    x: x + shape.left * scale - 3,
    y: waterY,
    width: (shape.right - shape.left) * scale + 6,
    height: SCENE_HEIGHT - waterY,
  };

  // 12 × 9 px at 2.4, centred above the ship; the location flag on its corner.
  const main = { x: centre - 2.5 * scale, y: y + shape.flagTop * scale, width: 5 * scale, height: 3.75 * scale };
  const corner = { x: main.x + main.width * 0.725, y: main.y + main.height * 0.65, width: 3.08 * scale, height: 2.33 * scale };
  const { jurisdictionCountry: jurisdiction, locationCountry: location } = row;
  const flags: Flag[] =
    jurisdiction === null
      ? []
      : location === null || location === jurisdiction
        ? [{ country: jurisdiction, ...main }]
        : [{ country: jurisdiction, ...main }, { country: location, ...corner }];

  return { asn: row.asn, kind, x, y, scale, hull, boot, water, flags };
}

/**
 * The largest operators, largest first from the left; flags, not position,
 * say jurisdiction and location. Back to front: higher on screen = further.
 */
export function harbourLayout(operators: readonly OperatorRow[]): ShipPlacement[] {
  const moored = operators.slice(0, HARBOUR.maxShips);
  const scale = harbourScale(moored.length);
  const slot = slotWidth(moored.length);
  return moored
    .map((row, index) => {
      const waterline = ROW_WATERLINE + (WATERLINE_SHIFT[index] ?? 0); // fixed: bigger ships grow up
      return place(row, ROW_LEFT + slot * (index + 0.5), waterline - WATERLINE * scale, scale);
    })
    .toSorted((a, b) => a.y - b.y);
}
