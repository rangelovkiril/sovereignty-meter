import type { TabReport } from '#/utils/rules/aggregate.ts';
import { FOG_THRESHOLD } from '#/utils/config.ts';

export interface Badge {
  text: string;
  background: string;
  color: string;
}

const MUTED = (text: string): Badge => ({ text, background: '#4E5E66', color: '#FFFFFF' });

export const publicRequests = (report: TabReport) =>
  report.totalRequests - report.noIpRequests - report.localRequests;

export function isFog(report: TabReport): boolean {
  const count = publicRequests(report);
  return count > 0 && report.failedRequests >= count * FOG_THRESHOLD;
}

export function badgeFor(report: TabReport | null): Badge | null {
  if (!report || publicRequests(report) === 0) return null;
  if (isFog(report)) return MUTED('?');
  if (report.pendingRequests > 0) return MUTED('…');
  if (report.jurisdictionInShare === null) return MUTED('?');

  const percent = Math.round(report.jurisdictionInShare * 100);
  return percent >= 50
    ? { text: String(percent), background: '#E9B565', color: '#1F2D33' }
    : { text: String(percent), background: '#3B4C55', color: '#FFFFFF' };
}
