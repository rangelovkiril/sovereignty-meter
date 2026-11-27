// Applies badgeFor() to the toolbar, at most about once a second per tab.

import { browser } from 'wxt/browser';

import { badgeFor } from './badge.ts';
import { getReport } from './report.ts';

const THROTTLE_MS = 1000;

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
 * Updates the tab's badge now, then at most once per THROTTLE_MS: changes in
 * between are folded into one more update when the time is up.
 */
export function scheduleBadge(tabId: number): void {
  if (timers.has(tabId)) {
    updateAgain.add(tabId);
    return;
  }
  update(tabId).catch((error: unknown) => console.error('Sovereignty Meter:', error));
  timers.set(
    tabId,
    setTimeout(() => {
      timers.delete(tabId);
      if (updateAgain.delete(tabId)) scheduleBadge(tabId);
    }, THROTTLE_MS),
  );
}

export function forgetTab(tabId: number): void {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  updateAgain.delete(tabId);
}

async function update(tabId: number): Promise<void> {
  const badge = badgeFor(await getReport(tabId));
  try {
    await action.setBadgeText({ tabId, text: badge?.text ?? '' });
    if (badge === null) return;
    await action.setBadgeBackgroundColor({ tabId, color: badge.background });
    await action.setBadgeTextColor?.({ tabId, color: badge.color });
  } catch {
    // The tab was closed in the meantime: nothing to update.
  }
}
