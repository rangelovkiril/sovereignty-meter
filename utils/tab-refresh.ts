// When a tab's data changes: recompute its report, at most about once a
// second, and show it on the badge and in an open popup.

import { browser } from 'wxt/browser';

import type { TabReport } from './aggregate.ts';
import { badgeFor } from './badge.ts';
import { REFRESH_THROTTLE_MS } from './config.ts';
import { publishReport } from './popup-port.ts';
import { getReport } from './report.ts';


/**
 * Chrome MV3 calls it `action`, Firefox MV2 `browserAction`. Only the three
 * calls we use; setBadgeTextColor is missing from the MV2 types although
 * Firefox has it, so it is optional here.
 */
interface BadgeApi {
  setBadgeText(details: { tabId: number; text: string }): unknown;
  setBadgeBackgroundColor(details: { tabId: number; color: string }): unknown;
  setBadgeTextColor?(details: { tabId: number; color: string }): unknown;
}

const action: BadgeApi = browser.action ?? browser.browserAction;

const timers = new Map<number, ReturnType<typeof setTimeout>>();
const updateAgain = new Set<number>();

/**
 * Refreshes the tab now, then at most once per REFRESH_THROTTLE_MS: changes in
 * between are folded into one more refresh when the time is up.
 */
export function scheduleRefresh(tabId: number): void {
  if (timers.has(tabId)) {
    updateAgain.add(tabId);
    return;
  }
  update(tabId).catch((error: unknown) => console.error('Sovereignty Meter:', error));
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
    // The tab was closed in the meantime: nothing to update.
  }
}
