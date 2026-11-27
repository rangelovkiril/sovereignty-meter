// What the toolbar badge shows for a report (Brand book 05). Pure; the
// background applies it with the action API (badge-updater.ts).

import type { TabReport } from './aggregate.ts';

export interface Badge {
  text: string;
  background: string;
  color: string;
}

const SLATE = '#3B4C55'; // under 50 %
const SAND = '#E9B565'; // 50 % and above
const INK = '#1F2D33';
const MUTED = '#4E5E66'; // looking up, fog
const WHITE = '#FFFFFF';

/** At least this share of public requests failed to resolve → fog. */
export const FOG_THRESHOLD = 0.5;

/** Requests to public servers: everything with an IP except local ones. */
export function publicRequests(report: TabReport): number {
  return report.totalRequests - report.noIpRequests - report.localRequests;
}

/** RIPEstat is failing for too much of the page to show a number (badge and popup). */
export function isFog(report: TabReport): boolean {
  const count = publicRequests(report);
  return count > 0 && report.failedRequests >= count * FOG_THRESHOLD;
}

/**
 * null means no badge at all: no data for the tab, or nothing to measure
 * (only local addresses or no IPs, e.g. an app on localhost).
 */
export function badgeFor(report: TabReport | null): Badge | null {
  if (report === null) return null;

  if (publicRequests(report) === 0) return null;
  if (isFog(report)) return { text: '?', background: MUTED, color: WHITE };
  if (report.pendingRequests > 0) {
    return { text: '…', background: MUTED, color: WHITE };
  }
  // Nothing pending, yet no jurisdiction known (e.g. only "EU"-coded ASes).
  if (report.jurisdictionInShare === null) {
    return { text: '?', background: MUTED, color: WHITE };
  }

  const percent = Math.round(report.jurisdictionInShare * 100);
  return percent >= 50
    ? { text: String(percent), background: SAND, color: INK }
    : { text: String(percent), background: SLATE, color: WHITE };
}
