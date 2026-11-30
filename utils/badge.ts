// What the toolbar badge shows (Brand book 05). Pure.

import type { TabReport } from './aggregate.ts';
import { FOG_THRESHOLD } from './config.ts';

export interface Badge {
  text: string;
  background: string;
  color: string;
}

const MUTED = (text: string): Badge => ({ text, background: '#4E5E66', color: '#FFFFFF' });

/** Everything with an IP except local addresses. */
export const publicRequests = (report: TabReport) =>
  report.totalRequests - report.noIpRequests - report.localRequests;

/** Too much of the page failed to resolve to show a number (badge and popup). */
export function isFog(report: TabReport): boolean {
  const count = publicRequests(report);
  return count > 0 && report.failedRequests >= count * FOG_THRESHOLD;
}

/** null: no badge (no data, or nothing public to measure, e.g. localhost). */
export function badgeFor(report: TabReport | null): Badge | null {
  if (report === null || publicRequests(report) === 0) return null;
  if (isFog(report)) return MUTED('?');
  if (report.pendingRequests > 0) return MUTED('…');
  if (report.jurisdictionInShare === null) return MUTED('?'); // only unknown jurisdictions

  const percent = Math.round(report.jurisdictionInShare * 100);
  return percent >= 50
    ? { text: String(percent), background: '#E9B565', color: '#1F2D33' } // sand, ink
    : { text: String(percent), background: '#3B4C55', color: '#FFFFFF' }; // slate, white
}
