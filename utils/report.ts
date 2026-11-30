import { aggregate, type TabReport } from './aggregate.ts';
import { ipInfoLookup } from './resolver.ts';
import { getSettings } from './settings-store.ts';
import { formatIp } from './ip.ts';
import { serverIps } from './tab-state.ts';
import { getTabState } from './tab-store.ts';

export async function getReport(tabId: number): Promise<TabReport | null> {
  const [state, infoOf, settings] = await Promise.all([getTabState(tabId), ipInfoLookup(), getSettings()]);
  // Synchronous from here on: a request arriving between collecting IPs and aggregating would count as pending.
  if (state === null) return null;
  const info = new Map(serverIps(state).map((ip) => [formatIp(ip), infoOf(ip)] as const));
  return aggregate(state, info, settings.region);
}
