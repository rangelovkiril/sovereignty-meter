// Where each ship goes in the 380 × 136 harbour scene (Brand book 04). Pure:
// scene.ts only turns these numbers into SVG elements.
//
// Ships are drawn in their own units (a 36-unit-wide box, waterline near
// y 19.75) and placed with translate + scale.

import type { OperatorRow } from './aggregate.ts';
import type { OperatorClass } from './operators.ts';

export type ShipKind = 'lng' | 'feeder' | 'coaster' | 'tug';

/** Ship type = operator class; `other` reuses the coaster in neutral colours. */
const KIND: Readonly<Record<OperatorClass, ShipKind>> = {
  hyperscaler: 'lng',
  cdn: 'feeder',
  hosting: 'coaster',
  'local-isp': 'tug',
  other: 'coaster',
};

/** Hull extent in ship units (from the mock-ups), and how high the flag floats. */
const SHAPE: Readonly<Record<ShipKind, { left: number; right: number; flagTop: number }>> = {
  lng: { left: 7, right: 29, flagTop: 7 },
  feeder: { left: 9, right: 27, flagTop: 7.5 },
  coaster: { left: 8.5, right: 27.5, flagTop: 6.7 },
  tug: { left: 11.5, right: 24.5, flagTop: 6.2 },
};

const SHIP_CENTRE = 18; // units: every ship is centred in its 36-unit box
const WATERLINE = 19.75; // units

const MAX_MOORED = 5;
const HARBOUR_LEFT = 8; // px: the moored row spans from here …
const HARBOUR_RIGHT = 296; // … to just before the rock
const HARBOUR_WATERLINE = 121.4; // px, as in the mock-up (74 + 19.75 × 2.4)
const WATERLINE_SHIFT = [-2.5, 2.5, -1, 3.5, -2]; // px, so the row breathes
const WIDEST_HULL = 22; // units (the LNG carrier)
const MAX_SCALE = 4;

const HORIZON_SCALE = 0.9;
const HORIZON_CENTRE = 310.1; // before the rock
const HORIZON_Y = 88;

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
  /** transform="translate(x y) scale(scale)" */
  x: number;
  y: number;
  scale: number;
  hull: string;
  boot: string;
  /** The strip of water the ship sinks into, drawn right after it. */
  water: { x: number; y: number; width: number; height: number };
  /** Jurisdiction flag, and the small location flag when it differs. */
  flags: Flag[];
}

export interface HarbourLayout {
  /** In drawing order: back (higher on screen) to front. */
  ships: ShipPlacement[];
}

/** The same operator always gets the same colours. */
export function paintFor(asn: number, operatorClass: OperatorClass): readonly [string, string] {
  if (operatorClass === 'other') return NEUTRAL_PAINT;
  return PAINT[asn % PAINT.length] ?? NEUTRAL_PAINT;
}

/**
 * px per unit for `count` moored ships, the same for all of them. Five ships
 * use the Brand book's 2.4; fewer get bigger, as long as the widest hull
 * still leaves a gap in its slot, up to MAX_SCALE.
 */
export function harbourScale(count: number): number {
  if (count >= MAX_MOORED) return 2.4;
  const slot = (HARBOUR_RIGHT - HARBOUR_LEFT) / Math.max(count, 1);
  return Math.min(MAX_SCALE, (slot - 6) / WIDEST_HULL);
}

function place(row: OperatorRow, centre: number, y: number, scale: number, horizon: boolean): ShipPlacement {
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

  // Flags float above the ship, centred; the location flag sits on the
  // jurisdiction flag's lower-right corner. Unknown countries get no flag.
  const flags: Flag[] = [];
  // Moored flags grow with the ship (12 × 9 px at the Brand book's 2.4).
  const [width, height] = horizon ? [7, 5.25] : [5 * scale, 3.75 * scale];
  const flagX = centre - width / 2;
  const flagY = horizon ? y + 4 : y + shape.flagTop * scale;
  if (row.jurisdictionCountry !== null) {
    flags.push({ country: row.jurisdictionCountry, x: flagX, y: flagY, width, height });
    if (row.locationCountry !== null && row.locationCountry !== row.jurisdictionCountry) {
      const [cornerWidth, cornerHeight] = horizon ? [4.3, 3.2] : [3.08 * scale, 2.33 * scale];
      flags.push({
        country: row.locationCountry,
        x: flagX + width * 0.725,
        y: flagY + height * 0.65,
        width: cornerWidth,
        height: cornerHeight,
      });
    }
  }

  return { asn: row.asn, kind, x, y, scale, hull, boot, water, flags };
}

/**
 * Up to five operators served from inside the region are moored, largest
 * first, spread evenly and as big as the row allows; the largest one served
 * from outside rides small on the horizon — far away means foreign. Unknown
 * locations and everything else stay in the list only.
 */
export function harbourLayout(operators: readonly OperatorRow[]): HarbourLayout {
  const ships: ShipPlacement[] = [];

  const outside = operators.find((row) => row.location === 'out');
  if (outside !== undefined) ships.push(place(outside, HORIZON_CENTRE, HORIZON_Y, HORIZON_SCALE, true));

  const moored = operators.filter((row) => row.location === 'in').slice(0, MAX_MOORED);
  const scale = harbourScale(moored.length);
  const slot = (HARBOUR_RIGHT - HARBOUR_LEFT) / Math.max(moored.length, 1);
  moored.forEach((row, index) => {
    const centre = HARBOUR_LEFT + slot * (index + 0.5);
    // Keep the waterline where it is; a bigger ship grows upwards.
    const waterline = HARBOUR_WATERLINE + (WATERLINE_SHIFT[index] ?? 0);
    ships.push(place(row, centre, waterline - WATERLINE * scale, scale, false));
  });

  // Back to front: a ship higher on screen is further away. The horizon ship
  // is the furthest of all.
  ships.sort((a, b) => a.y - b.y);
  return { ships };
}
