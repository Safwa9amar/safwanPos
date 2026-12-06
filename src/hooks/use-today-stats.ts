"use client";

import { fetchTodayStats } from "@/app/stats/actions";
import { useAuth } from "@/context/auth-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { TODAY_KEY, TODAY_PROFIT_KEY } from "@/lib/offline/reports-keys";
import { canSee } from "@/lib/offline/roles";
import { ensureOk } from "@/lib/offline/snapshots";

export interface TodayStats {
  totalRevenue: number;
  totalSales: number;
  totalItemsSold: number;
  /** null for cashiers (margins are not theirs to see) and when the profit copy is not saved. */
  totalProfit: number | null;
}

type Answer = Awaited<ReturnType<typeof fetchTodayStats>>;
type Ok = Exclude<Answer, { error: string }>;

// The figures and the profit are two saved copies (different roles may see them) fed by ONE request.
let inflight: Promise<Ok> | null = null;
const loadToday = (): Promise<Ok> => {
  if (!inflight) {
    inflight = fetchTodayStats()
      .then((r) => ensureOk(r) as Ok)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

/**
 * Today's headline numbers for the home page, saved on this PC. Revenue / sales / items are visible to every role
 * (`reports.today`); the profit is its own copy (`reports.today.profit`, owner / manager / repair) so it never sits readable on a
 * cashier's till.
 */
export function useTodayStats(): { stats: TodayStats | null; savedAt: string | null; fromCache: boolean } {
  const { user } = useAuth();
  const profitAllowed = canSee(user?.posRole ?? null, "admin_repair");
  const figures = useSnapshot<Omit<TodayStats, "totalProfit">>(
    TODAY_KEY,
    async () => {
      const { totalRevenue, totalSales, totalItemsSold } = await loadToday();
      return { totalRevenue, totalSales, totalItemsSold };
    },
    { minRole: "all" }
  );
  const profit = useSnapshot<{ totalProfit: number | null }>(TODAY_PROFIT_KEY, async () => ({ totalProfit: (await loadToday()).totalProfit }), { minRole: "admin_repair", enabled: profitAllowed });
  if (!figures.data) return { stats: null, savedAt: null, fromCache: false };
  return {
    stats: { ...figures.data, totalProfit: profit.data?.totalProfit ?? null },
    savedAt: figures.savedAt,
    fromCache: figures.fromCache,
  };
}
