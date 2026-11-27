// Fills the popup's static skeleton (index.html) from a report. Everything
// from RIPEstat goes in through textContent, never innerHTML.

import type { OperatorRow, TabReport } from '../../utils/aggregate.ts';
import {
  flagPath,
  formatAsLine,
  formatRequests,
  formatShare,
  REGION_LABELS,
  REGION_SHORT,
} from '../../utils/format.ts';
import type { UnsupportedReason } from '../../utils/messages.ts';

/** getElementById that fails loudly if index.html and this file disagree. */
function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`popup: #${id} missing`);
  return element;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A flag image, or an empty box when the country is unknown. */
function flag(country: string | null, size: 'large' | 'small'): HTMLElement {
  const box = element('span', `flag flag-${size} flag-none`);
  box.title = 'Unknown';
  const path = flagPath(country);
  if (path === null || country === null) return box;

  const image = element('img', `flag flag-${size}`);
  image.src = path;
  image.alt = country.toUpperCase();
  image.title = country.toUpperCase();
  // A code we have no file for (e.g. a non-ISO one): fall back to the box.
  image.addEventListener('error', () => image.replaceWith(box), { once: true });
  return image;
}

function operatorItem(row: OperatorRow): HTMLLIElement {
  const item = element('li', 'operator');
  const name = element('div', '');
  name.append(
    element('div', 'operator-name', row.holder ?? `AS${row.asn}`),
    element('div', 'operator-as', formatAsLine(row.asn, row.otherAsns, row.operatorClass)),
  );
  item.append(
    flag(row.jurisdictionCountry, 'large'),
    name,
    flag(row.locationCountry, 'small'),
    element('div', 'operator-count', String(row.requests)),
  );
  return item;
}

function noteItem(label: string, count: number): HTMLLIElement {
  const item = element('li', 'note');
  item.append(element('span', '', label), element('span', 'note-count', String(count)));
  return item;
}

export function renderReport(report: TabReport): void {
  byId('message').hidden = true;
  byId('report').hidden = false;

  byId('host').textContent = report.pageHost;
  byId('requests').textContent = formatRequests(report.totalRequests);

  const region = REGION_SHORT[report.region];
  byId('jurisdiction').textContent = formatShare(report.jurisdictionInShare);
  byId('jurisdiction-label').textContent = `${region} jurisdiction`;
  byId('location').textContent = formatShare(report.locationInShare);
  byId('location-label').textContent = `${region} location`;

  byId('operators').replaceChildren(...report.operators.map(operatorItem));

  // What is left out of the percentages, and why. Unresolved always shows.
  const notes = [noteItem('Unresolved, not counted', report.unresolvedRequests)];
  if (report.localRequests > 0) notes.push(noteItem('Local network, not counted', report.localRequests));
  if (report.noIpRequests > 0) notes.push(noteItem('No server IP, not counted', report.noIpRequests));
  if (report.inheritedRequests > 0) {
    notes.push(noteItem('Cached, counted for their host', report.inheritedRequests));
  }
  byId('notes').replaceChildren(...notes);

  const ipv6 = report.ipv6Share === null ? 'IPv6 –' : `IPv6 ${formatShare(report.ipv6Share)}`;
  byId('footer-info').textContent = `${ipv6} · ${REGION_LABELS[report.region]}`;
}

/** Placeholder until the designed states arrive in step 12. */
export function renderUnsupported(reason: UnsupportedReason): void {
  byId('report').hidden = true;
  byId('host').textContent = '';
  byId('requests').textContent = '';
  byId('footer-info').textContent = '';
  const message = byId('message');
  message.hidden = false;
  message.textContent =
    reason === 'restricted-url'
      ? 'Browser pages aren’t served from anywhere.'
      : 'No data for this page yet — reload it.';
}
