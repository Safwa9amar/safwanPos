import { format, subDays } from "date-fns";

import { snapKey } from "@/lib/offline/snapshots";

/**
 * Snapshot keys of the reports area pages (`/dashboard`, `/home`, `/stats`, `/reports/*`, `/strategy`, `/zakat`).
 * One key per filter, so each period / range is its own saved copy. See docs/offline-page-recipe.md.
 *
 * minRole of each (never weaker than the route's own gate):
 *   reports.today            "all"          revenue / sales / items only (the profit figure lives under its own key)
 *   reports.today.profit     "perm:any:see_costs,sales_history" the day's profit
 *   reports.stats.<range>    "perm:reports" /stats (carries profit and purchase cost)
 *   reports.dashboard.*      "perm:all:reports,see_costs" /dashboard
 *   reports.sales.*          "perm:sales_history" /reports/history
 *   reports.ai.history       "perm:reports" /reports/ai-history
 *   reports.strategy*        "perm:all:reports,see_costs" /strategy
 *   reports.zakat            "perm:all:reports,see_costs" /zakat
 */
export const TODAY_KEY = "reports.today";
export const TODAY_PROFIT_KEY = "reports.today.profit";

export const STATS_RANGES = ["today", "7d", "30d", "this-month", "this-year"] as const;
export type StatsRange = (typeof STATS_RANGES)[number];
export const DEFAULT_STATS_RANGE: StatsRange = "7d";
export const statsKey = (range: StatsRange): string => snapKey("reports.stats", range);

export const DASHBOARD_PERIODS = ["today", "this_week", "this_month", "this_year"] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const dashboardKey = (period: DashboardPeriod): string => snapKey("reports.dashboard", period);
export const DASHBOARD_STORE_KEY = "reports.dashboardStore";

export const AI_HISTORY_KEY = "reports.ai.history";

export const STRATEGY_KEY = "reports.strategy";
export const STRATEGY_CHAT_KEY = "reports.strategy.chat";

export const ZAKAT_KEY = "reports.zakat";

/** The sales history opens on the last 30 days; that window has ONE stable key (a date in the key would be new every day). */
export const SALES_LAST30_KEY = "reports.sales.last30";
const ymd = (d: Date) => format(d, "yyyy-MM-dd");

/** Key of the saved sales of a date range. The default window (30 days back to today) is `reports.sales.last30`; no range at all is `reports.sales.all`. */
export function salesKey(from: Date | undefined, to: Date | undefined, now: Date = new Date()): string {
  if (!from || !to) return "reports.sales.all";
  if (ymd(from) === ymd(subDays(now, 30)) && ymd(to) === ymd(now)) return SALES_LAST30_KEY;
  return snapKey("reports.sales", { from: ymd(from), to: ymd(to) });
}

/** The other periods / ranges worth saving in the background once one of them loaded online (cheap: a few KB each). */
export const otherStatsRanges = (current: StatsRange): StatsRange[] => STATS_RANGES.filter((r) => r !== current);
export const otherDashboardPeriods = (current: DashboardPeriod): DashboardPeriod[] => DASHBOARD_PERIODS.filter((p) => p !== current);
