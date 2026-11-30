// Popup ↔ background, all over one long-lived port. Plain JSON only.

import type { TabReport } from './aggregate.ts';
import { isRecord } from './guards.ts';

export const PORT_NAME = 'report';

export type PopupMessage =
  | { type: 'report:watch'; tabId: number } // report now and on every change
  | { type: 'lookup:retry' }
  | { type: 'cache:clear' };

export type UnsupportedReason = 'restricted-url' | 'no-data';

export type BackgroundMessage =
  | { type: 'report:update'; report: TabReport }
  | { type: 'report:unsupported'; reason: UnsupportedReason };

export function isPopupMessage(value: unknown): value is PopupMessage {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'report:watch':
      return typeof value.tabId === 'number' && Number.isInteger(value.tabId) && value.tabId >= 0;
    case 'lookup:retry':
    case 'cache:clear':
      return true;
    default:
      return false;
  }
}

/** The envelope only: the report comes from our own background. */
export function isBackgroundMessage(value: unknown): value is BackgroundMessage {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'report:update':
      return isRecord(value.report);
    case 'report:unsupported':
      return value.reason === 'restricted-url' || value.reason === 'no-data';
    default:
      return false;
  }
}

/** http(s) pages where browsers let no extension observe. */
const STORE_HOSTS: ReadonlySet<string> = new Set([
  'chromewebstore.google.com',
  'chrome.google.com',
  'addons.mozilla.org',
  'microsoftedge.microsoft.com',
]);

/**
 * Without the `tabs` permission `tab.url` is only there for pages our host
 * permission covers: no URL means a browser page; a visible one means the page
 * loaded before we were running — unless it is an extension store.
 */
export function unsupportedReason(url: string | undefined): UnsupportedReason {
  if (url === undefined || !URL.canParse(url)) return 'restricted-url';
  const { protocol, hostname } = new URL(url);
  return (protocol === 'http:' || protocol === 'https:') && !STORE_HOSTS.has(hostname) ? 'no-data' : 'restricted-url';
}
