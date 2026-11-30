// Small DOM helpers. Text always goes in through textContent, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Fails loudly if index.html and the code disagree about an id. */
export function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`popup: #${id} missing`);
  return found;
}

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** SVG needs createElementNS. Numbers are rounded to two decimals. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes).forEach(([name, value]) =>
    node.setAttribute(name, typeof value === 'number' ? String(Math.round(value * 100) / 100) : value),
  );
  return node;
}
