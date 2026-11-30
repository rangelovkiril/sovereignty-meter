import { aggregate, type TabReport } from '#/utils/rules/aggregate.ts';
import { ipInfoLookup } from '#/utils/lookup/resolver.ts';
import { getSettings } from '#/utils/settings/settings-store.ts';
import { formatIp } from '#/utils/network/ip.ts';
import { serverIps } from '#/utils/tabs/tab-state.ts';
import { getTabState } from '#/utils/tabs/tab-store.ts';

export async function getReport(tabId: number): Promise<TabReport | null> {
  const [state, infoOf, settings] = await Promise.all([getTabState(tabId), ipInfoLookup(), getSettings()]);
  // Synchronous from here on: a request arriving between collecting IPs and aggregating would count as pending.
  if (!state) return null;
  const info = new Map(serverIps(state).map((ip) => [formatIp(ip), infoOf(ip)] as const));
  return aggregate(state, info, settings.region);
}
