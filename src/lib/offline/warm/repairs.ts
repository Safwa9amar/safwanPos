import { REPAIRS_LIST_KEY, REPAIRS_MIN_ROLE, REPAIRS_PURCHASES_KEY, repairStatsKey } from "@/lib/offline/repairs-data";
import { DEFAULT_REPAIR_STATS_RANGE, loadPurchases, loadRepairList, loadRepairStats } from "@/lib/offline/repairs-loaders";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Repairs area (behind `FEATURES.repairs`): the ticket list, the part purchases and the default stats range (the page's own default).
 * Each fetcher is the page's own (`repairs-loaders.ts`) and each key comes from the page's builder, called with the same clock (`now`):
 * the stats key carries the day / month / year marker. Ticket details (`repairs.item.<id>`) are NOT warmed here: the list page stores them
 * (up to 40 requests) when it is opened.
 */
export const repairsWarmers: WarmerList = (now) => [
  // components/repairs/repairs-page-client.tsx
  { key: REPAIRS_LIST_KEY, minRole: REPAIRS_MIN_ROLE, feature: "repairs", fetch: loadRepairList },
  // components/repairs/purchases/purchases-page-client.tsx
  { key: REPAIRS_PURCHASES_KEY, minRole: REPAIRS_MIN_ROLE, feature: "repairs", fetch: loadPurchases },
  // components/repairs/repair-stats-client.tsx
  { key: repairStatsKey(DEFAULT_REPAIR_STATS_RANGE, now), minRole: REPAIRS_MIN_ROLE, feature: "repairs", fetch: () => loadRepairStats(DEFAULT_REPAIR_STATS_RANGE, now) },
];
