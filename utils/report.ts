// The current report for a tab: its state + what the caches know, aggregated.

import { aggregate, type IpInfo, type TabReport } from './aggregate.ts';
import { ipInfoLookup } from './resolver.ts';
import { getSettings } from './settings-store.ts';
import { ipsOf } from './tab-state.ts';
import { getTabState } from './tab-store.ts';

/** null if we have no data for the tab (browser page, or loaded before us). */
export async function getReport(tabId: number): Promise<TabReport | null> {
  // All the waiting happens here. What follows is synchronous, so no request
  // can be added between collecting the IPs and aggregating them — otherwise
  // a new IP would be missing from `info` and wrongly count as pending.
  const [state, infoOf, settings] = await Promise.all([getTabState(tabId), ipInfoLookup(), getSettings()]);
  if (state === null) return null;

  const info = new Map<string, IpInfo>();
  for (const ip of ipsOf(state)) info.set(ip, infoOf(ip));
  return aggregate(state, info, settings.region);
}
