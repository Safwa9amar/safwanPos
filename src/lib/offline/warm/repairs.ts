import { endOfDay, startOfDay, subDays } from "date-fns";

import { getRepairJobs } from "@/app/repairs/actions";
import { getPartPurchases } from "@/app/repairs/purchases/actions";
import { getRepairStats } from "@/app/repairs/stats/actions";
import { REPAIRS_LIST_KEY, REPAIRS_MIN_ROLE, REPAIRS_PURCHASES_KEY, repairStatsKey, toListData, toPurchasesWire } from "@/lib/offline/repairs-data";
import { ensureOk } from "@/lib/offline/snapshots";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Repairs area (behind `FEATURES.repairs`): the ticket list, the part purchases and the default stats range (30 days, the page's own
 * default). Ticket details (`repairs.item.<id>`) are NOT warmed here: the list page stores them (up to 40 requests) when it is opened.
 */
export const repairsWarmers: WarmerList = (now) => [
  // components/repairs/repairs-page-client.tsx
  { key: REPAIRS_LIST_KEY, minRole: REPAIRS_MIN_ROLE, feature: "repairs", fetch: async () => toListData(ensureOk(await getRepairJobs()).jobs) },
  // components/repairs/purchases/purchases-page-client.tsx
  { key: REPAIRS_PURCHASES_KEY, minRole: REPAIRS_MIN_ROLE, feature: "repairs", fetch: async () => toPurchasesWire(ensureOk(await getPartPurchases())) },
  {
    // components/repairs/repair-stats-client.tsx, range "30d": same bounds as its `dateRangeFor("30d")`
    key: repairStatsKey("30d"),
    minRole: REPAIRS_MIN_ROLE,
    feature: "repairs",
    fetch: async () => ensureOk(await getRepairStats({ from: subDays(startOfDay(now), 29), to: endOfDay(now) }, -now.getTimezoneOffset())),
  },
];
