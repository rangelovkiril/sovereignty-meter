// A tab's data changed: recompute its report (at most once per throttle
// period) and show it on the badge and in an open popup.

import { browser } from 'wxt/browser';

import type { TabReport } from './aggregate.ts';
import { badgeFor } from './badge.ts';
import { REFRESH_THROTTLE_MS } from './config.ts';
import { logError } from './log.ts';
import { publishReport } from './popup-port.ts';
import { getReport } from './report.ts';

/** `action` in MV3, `browserAction` in MV2; the MV2 types lack setBadgeTextColor. */
interface BadgeApi {
  setBadgeText(details: { tabId: number; text: string }): unknown;
  setBadgeBackgroundColor(details: { tabId: number; color: string }): unknown;
  setBadgeTextColor?(details: { tabId: number; color: string }): unknown;
}

const action: BadgeApi = browser.action ?? browser.browserAction;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const updateAgain = new Set<number>();

/** Now, then once more at the end of the period if anything changed meanwhile. */
export function scheduleRefresh(tabId: number): void {
  if (timers.has(tabId)) {
    updateAgain.add(tabId);
    return;
  }
  update(tabId).catch(logError);
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      if (updateAgain.delete(tabId)) scheduleRefresh(tabId);
    }, REFRESH_THROTTLE_MS),
  );
}

export function forgetTab(tabId: number): void {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  updateAgain.delete(tabId);
}

async function update(tabId: number): Promise<void> {
  const report = await getReport(tabId);
  await Promise.all([applyBadge(tabId, report), publishReport(tabId, report)]);
}

async function applyBadge(tabId: number, report: TabReport | null): Promise<void> {
  const badge = badgeFor(report);
  try {
    await action.setBadgeText({ tabId, text: badge?.text ?? '' });
    if (badge === null) return;
    await action.setBadgeBackgroundColor({ tabId, color: badge.background });
    await action.setBadgeTextColor?.({ tabId, color: badge.color });
  } catch {
    // tab closed meanwhile
  }
}
