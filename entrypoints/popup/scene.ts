// Puts the ships of a report into the harbour scene (index.html). The layout
// itself is computed in utils/harbour.ts; this only creates SVG elements.

import type { OperatorRow } from '../../utils/aggregate.ts';
import { flagPath } from '../../utils/format.ts';
import { harbourLayout } from '../../utils/harbour.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** SVG elements need createElementNS; attributes are set one by one. */
function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, typeof value === 'number' ? String(Math.round(value * 100) / 100) : value);
  }
  return node;
}

function byId(id: string): Element {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`popup: #${id} missing`);
  return element;
}

/**
 * Draws the operators' ships; an empty list leaves the harbour empty (browser
 * pages, no data). In fog the ships turn grey and the flags disappear (CSS).
 */
export function drawScene(operators: readonly OperatorRow[], fog: boolean): void {
  byId('scene').classList.toggle('fog', fog);

  const ships: SVGElement[] = [];
  const flags: SVGElement[] = [];
  for (const ship of harbourLayout(operators).ships) {
    const use = svg('use', {
      href: `#ship-${ship.kind}`,
      transform: `translate(${Math.round(ship.x * 100) / 100} ${ship.y}) scale(${ship.scale})`,
      class: 'ship',
    });
    // The template paints its hull and boot-topping with these.
    use.style.setProperty('--hull', ship.hull);
    use.style.setProperty('--boot', ship.boot);
    ships.push(use, svg('rect', { class: 'water', opacity: 0.6, ...ship.water }));

    for (const flag of ship.flags) {
      const path = flagPath(flag.country);
      if (path === null) continue;
      flags.push(
        svg('image', {
          href: path,
          x: flag.x,
          y: flag.y,
          width: flag.width,
          height: flag.height,
          preserveAspectRatio: 'none',
        }),
      );
    }
  }
  byId('ships').replaceChildren(...ships);
  byId('flags').replaceChildren(...flags);
}
