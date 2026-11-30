// Fills the static skeleton in index.html from a report.

import type { OperatorRow, TabReport } from '../../utils/aggregate.ts';
import { isFog } from '../../utils/badge.ts';
import { flagPath, formatAsLine, formatRequests, formatShare, REGION_LABELS, REGION_SHORT } from '../../utils/format.ts';
import type { UnsupportedReason } from '../../utils/messages.ts';
import { byId, element } from './dom.ts';
import { drawScene } from './scene.ts';

/** What the state button does; main.ts acts on it. */
export type StateAction = 'retry' | 'reload';

function flag(country: string | null, size: 'large' | 'small'): HTMLElement {
  const box = element('span', `flag flag-${size} flag-none`);
  box.title = 'Unknown';
  const path = flagPath(country);
  if (path === null || country === null) return box;

  const image = element('img', `flag flag-${size}`);
  image.src = path;
  image.alt = image.title = country.toUpperCase();
  image.addEventListener('error', () => image.replaceWith(box), { once: true }); // no file for that code
  return image;
}

function operatorItem(row: OperatorRow): HTMLLIElement {
  const name = element('div', '');
  name.append(
    element('div', 'operator-name', row.holder ?? `AS${row.asn}`),
    element('div', 'operator-as', formatAsLine(row.asn, row.otherAsns, row.operatorClass)),
  );
  const item = element('li', 'operator');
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

function setHeader(host: string, right: string): void {
  byId('host').textContent = host;
  byId('requests').textContent = right;
}

function setFooter(report: TabReport | null): void {
  byId('footer-info').textContent =
    report === null ? '' : `IPv6 ${formatShare(report.ipv6Share)} · ${REGION_LABELS[report.region]}`;
}

function showState(title: string, text: string, action: { label: string; does: StateAction } | null): void {
  byId('report').hidden = true;
  byId('state').hidden = false;
  byId('state-title').textContent = title;
  byId('state-text').textContent = text;

  const button = byId('state-action');
  if (!(button instanceof HTMLButtonElement)) throw new Error('popup: #state-action is not a button');
  button.hidden = action === null;
  button.disabled = false;
  if (action !== null) {
    button.textContent = action.label;
    button.dataset.action = action.does;
  }
}

export function renderReport(report: TabReport): void {
  if (isFog(report)) {
    renderFog(report);
    return;
  }
  byId('state').hidden = true;
  byId('report').hidden = false;
  drawScene(report.operators, false);
  setHeader(report.pageHost, formatRequests(report.totalRequests));
  setFooter(report);

  const region = REGION_SHORT[report.region];
  byId('jurisdiction').textContent = formatShare(report.jurisdictionInShare);
  byId('jurisdiction-label').textContent = `${region} jurisdiction`;
  byId('location').textContent = formatShare(report.locationInShare);
  byId('location-label').textContent = `${region} location`;
  byId('operators').replaceChildren(...report.operators.map(operatorItem));

  // What is left out of the percentages, and why. Unresolved always shows.
  const notes = [
    { label: 'Looking up, not counted yet', count: report.pendingRequests },
    { label: 'Unresolved, not counted', count: report.unresolvedRequests, always: true },
    { label: 'Local network, not counted', count: report.localRequests },
    { label: 'No server IP, not counted', count: report.noIpRequests },
    { label: 'Cached, counted for their host', count: report.inheritedRequests },
  ];
  byId('notes').replaceChildren(
    ...notes.filter(({ count, always }) => always || count > 0).map(({ label, count }) => noteItem(label, count)),
  );
}

function renderFog(report: TabReport): void {
  drawScene(report.operators, true);
  setHeader(report.pageHost, `${report.failedRequests} waiting`);
  setFooter(report);
  showState(
    'Fog over the harbour',
    'RIPEstat isn’t answering, so we can’t see whose flags these ships fly. Nothing is counted until the fog lifts.',
    { label: 'Retry', does: 'retry' },
  );
}

/** `host` is empty on browser pages: the browser doesn't show us their URL. */
export function renderUnsupported(reason: UnsupportedReason, host: string): void {
  drawScene([], false);
  setFooter(null);
  if (reason === 'restricted-url') {
    setHeader(host, 'browser page');
    showState(
      'No ships call here',
      'Browser pages aren’t served from anywhere. Open a website and its fleet will sail in.',
      null,
    );
  } else {
    setHeader(host, 'not watched');
    showState(
      'Reload to see the fleet',
      'This page loaded before Sovereignty Meter was watching, so its traffic went by unseen.',
      { label: 'Reload page', does: 'reload' },
    );
  }
}

/** No double clicks while the background works on it. */
export function markActionBusy(label: string): void {
  const button = byId('state-action');
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.textContent = label;
  }
}
