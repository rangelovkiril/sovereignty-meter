// Puts the ships into the harbour scene; the layout comes from utils/harbour.ts.

import type { OperatorRow } from '../../utils/aggregate.ts';
import { flagPath } from '../../utils/format.ts';
import { harbourLayout, type ShipPlacement } from '../../utils/harbour.ts';
import { byId, svg } from './dom.ts';

function ship(placement: ShipPlacement): SVGElement {
  const use = svg('use', {
    href: `#ship-${placement.kind}`,
    transform: `translate(${Math.round(placement.x * 100) / 100} ${placement.y}) scale(${placement.scale})`,
    class: 'ship',
  });
  use.style.setProperty('--hull', placement.hull); // inherited by the template
  use.style.setProperty('--boot', placement.boot);
  return use;
}

/** Empty list: empty harbour. In fog, CSS greys the ships and hides the flags. */
export function drawScene(operators: readonly OperatorRow[], fog: boolean): void {
  byId('scene').classList.toggle('fog', fog);
  const layout = harbourLayout(operators);

  byId('ships').replaceChildren(
    ...layout.flatMap((placement) => [ship(placement), svg('rect', { class: 'water', opacity: 0.6, ...placement.water })]),
  );
  byId('flags').replaceChildren(
    ...layout.flatMap(({ flags }) =>
      flags.flatMap(({ country, ...box }) => {
        const href = flagPath(country);
        return href === null ? [] : [svg('image', { href, ...box, preserveAspectRatio: 'none' })];
      }),
    ),
  );
}
