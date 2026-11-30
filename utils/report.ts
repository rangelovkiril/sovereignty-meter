import { aggregate, type TabReport } from './aggregate.ts';
import { ipInfoLookup } from './resolver.ts';
import { getSettings } from './settings-store.ts';
import { ipsOf } from './tab-state.ts';
import { getTabState } from './tab-store.ts';

/** null: no data for the tab (browser page, or loaded before us). */
export async function getReport(tabId: number): Promise<TabReport | null> {
  // All waiting first: the rest is synchronous, so no request can arrive
  // between collecting the IPs and aggregating (it would count as pending).
  const [state, infoOf, settings] = await Promise.all([getTabState(tabId), ipInfoLookup(), getSettings()]);
  if (state === null) return null;
  const info = new Map(ipsOf(state).values().map((ip) => [ip, infoOf(ip)] as const));
  return aggregate(state, info, settings.region);
}
