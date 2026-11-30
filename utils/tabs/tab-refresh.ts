import { browser } from 'wxt/browser';

import type { TabReport } from '#/utils/rules/aggregate.ts';
import { badgeFor } from '#/utils/ui/badge.ts';
import { REFRESH_THROTTLE_MS } from '#/utils/config.ts';
import { logError } from '#/utils/log.ts';
import { publishReport } from '#/utils/tabs/popup-port.ts';
import { getReport } from '#/utils/tabs/report.ts';

interface BadgeApi {
  setBadgeText(details: { tabId: number; text: string }): unknown;
  setBadgeBackgroundColor(details: { tabId: number; color: string }): unknown;
  setBadgeTextColor?(details: { tabId: number; color: string }): unknown;
}

const action: BadgeApi = browser.action ?? browser.browserAction;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const updateAgain = new Set<number>();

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
    if (!badge) return;
    await action.setBadgeBackgroundColor({ tabId, color: badge.background });
    await action.setBadgeTextColor?.({ tabId, color: badge.color });
  } catch {
  }
}
