// Messages between the popup and the background. Everything goes over one
// long-lived port: the popup opens it, says which tab it shows, and gets the
// report now and whenever it changes. Plain JSON only (no Map, Set, classes).

import type { TabReport } from './aggregate.ts';
import { isRecord } from './guards.ts';

export const PORT_NAME = 'report';

/** popup → background */
export type PopupMessage =
  | { type: 'report:watch'; tabId: number } // send this tab's report, now and on changes
  | { type: 'lookup:retry' } // forget recent failures, look the tab's IPs up again
  | { type: 'cache:clear' }; // drop every cached RIPEstat answer

export type UnsupportedReason = 'restricted-url' | 'no-data';

/** background → popup */
export type BackgroundMessage =
  | { type: 'report:update'; report: TabReport }
  | { type: 'report:unsupported'; reason: UnsupportedReason };

/** The background checks what arrives; only our popup can connect, but still. */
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

/** The popup checks the envelope; the report itself comes from our own code. */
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

/** Extension stores: http(s) pages where browsers let no extension observe. */
const STORE_HOSTS: ReadonlySet<string> = new Set([
  'chromewebstore.google.com',
  'chrome.google.com', // old Chrome Web Store, under /webstore
  'addons.mozilla.org',
  'microsoftedge.microsoft.com',
]);

/**
 * Why a tab has no data. Without the `tabs` permission, `tab.url` is only
 * present for pages our host permission covers: missing means a browser page
 * (chrome://, about:). A visible http(s) URL means the page was loaded before
 * the extension was running — unless it is an extension store.
 */
export function unsupportedReason(url: string | undefined): UnsupportedReason {
  if (url === undefined) return 'restricted-url';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'restricted-url';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'restricted-url';
  return STORE_HOSTS.has(parsed.hostname) ? 'restricted-url' : 'no-data';
}
