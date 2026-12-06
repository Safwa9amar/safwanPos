import { endOfDay, endOfMonth, endOfYear, startOfDay, startOfMonth, startOfYear, subDays } from "date-fns";

import { getRepairJob, getRepairJobs } from "@/app/repairs/actions";
import { getPartPurchases } from "@/app/repairs/purchases/actions";
import { getRepairStats } from "@/app/repairs/stats/actions";
import { toDetailWire, toListData, toPurchasesWire } from "@/lib/offline/repairs-data";
import { ensureOk } from "@/lib/offline/snapshots";

/**
 * The fetchers of the repairs pages, shared by the page (`useSnapshot`) and the background warm-up (`warm/repairs.ts`), so both store
 * EXACTLY the same shape under the same key. Each throws on failure.
 */

export const loadRepairList = async () => toListData(ensureOk(await getRepairJobs()).jobs);
export const loadRepairDetail = async (id: string) => toDetailWire(ensureOk(await getRepairJob(id)).job);
export const loadPurchases = async () => toPurchasesWire(ensureOk(await getPartPurchases()));

export const REPAIR_STATS_RANGES = ["today", "7d", "30d", "this-month", "this-year"] as const;
export type RepairStatsRange = (typeof REPAIR_STATS_RANGES)[number];
/** The range the stats page opens on (its `useState` initial value, and the one the warm-up saves). */
export const DEFAULT_REPAIR_STATS_RANGE: RepairStatsRange = "30d";

/** Resolved when asked (`now`), so a tab left open overnight still means today. */
export function repairStatsBounds(key: RepairStatsRange, now: Date = new Date()): { from: Date; to: Date } {
  switch (key) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "7d":
      return { from: subDays(startOfDay(now), 6), to: endOfDay(now) };
    case "this-month":
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case "this-year":
      return { from: startOfYear(now), to: endOfYear(now) };
    case "30d":
    default:
      return { from: subDays(startOfDay(now), 29), to: endOfDay(now) };
  }
}

/** Server-computed figures of one period: the shop's own clock decides the day boundaries (`-getTimezoneOffset`). */
export const loadRepairStats = async (range: RepairStatsRange, now: Date = new Date()) => ensureOk(await getRepairStats(repairStatsBounds(range, now), -now.getTimezoneOffset()));
