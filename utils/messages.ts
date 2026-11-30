import type { TabReport } from '#/utils/rules/aggregate.ts';
import { isRecord } from '#/utils/guards.ts';

export const PORT_NAME = 'report';

export type PopupMessage =
  | { type: 'report:watch'; tabId: number }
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

const STORE_HOSTS: ReadonlySet<string> = new Set([
  'chromewebstore.google.com',
  'chrome.google.com',
  'addons.mozilla.org',
  'microsoftedge.microsoft.com',
]);

// Without `tabs`, tab.url exists only for pages our host permission covers: none means a browser page.
export function unsupportedReason(url: string | undefined): UnsupportedReason {
  if (!url || !URL.canParse(url)) return 'restricted-url';
  const { protocol, hostname } = new URL(url);
  return (protocol === 'http:' || protocol === 'https:') && !STORE_HOSTS.has(hostname) ? 'no-data' : 'restricted-url';
}
