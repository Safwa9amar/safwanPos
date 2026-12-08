import { DEFAULT_PERIOD } from "@/lib/blink/types/dashboard";
import { loadAiHistory, loadPeriod, loadSalesLast30, salesForStorage, loadStats, loadStoreInfo, loadStrategy, loadStrategyChat, loadToday, loadZakat } from "@/lib/offline/reports-loaders";
import { AI_HISTORY_KEY, DASHBOARD_STORE_KEY, DEFAULT_STATS_RANGE, SALES_LAST30_KEY, STRATEGY_CHAT_KEY, STRATEGY_KEY, TODAY_KEY, TODAY_PROFIT_KEY, ZAKAT_KEY, dashboardKey, statsKey } from "@/lib/offline/reports-keys";
import { CASH_SESSIONS_KEY, loadCashSessions } from "@/lib/offline/cash-loaders";
import type { WarmerList } from "@/lib/offline/warm/types";

/** The two `reports.today*` copies come from ONE request: whichever warmer runs second reuses the answer (for 15 s). */
let todayAt = 0;
let todayAnswer: ReturnType<typeof loadToday> | null = null;
const today = () => {
  if (!todayAnswer || Date.now() - todayAt > 15_000) {
    todayAt = Date.now();
    todayAnswer = loadToday();
    todayAnswer.catch(() => {
      todayAnswer = null;
    });
  }
  return todayAnswer;
};

/** Reports area (`/home` figures, `/stats`, `/dashboard`, `/reports/*`, `/strategy`, `/zakat`): the default view of every page. */
export const reportsWarmers: WarmerList = () => [
  {
    key: TODAY_KEY,
    minRole: "all",
    fetch: async () => {
      const { totalRevenue, totalSales, totalItemsSold } = await today();
      return { totalRevenue, totalSales, totalItemsSold };
    },
  },
  { key: TODAY_PROFIT_KEY, minRole: "perm:any:see_costs,sales_history", fetch: async () => ({ totalProfit: (await today()).totalProfit }) },
  { key: statsKey(DEFAULT_STATS_RANGE), minRole: "perm:reports", fetch: () => loadStats(DEFAULT_STATS_RANGE) },
  { key: dashboardKey(DEFAULT_PERIOD), minRole: "perm:all:reports,see_costs", fetch: () => loadPeriod(DEFAULT_PERIOD) },
  { key: DASHBOARD_STORE_KEY, minRole: "perm:all:reports,see_costs", fetch: loadStoreInfo },
  { key: AI_HISTORY_KEY, minRole: "perm:reports", fetch: loadAiHistory },
  { key: SALES_LAST30_KEY, minRole: "perm:sales_history", fetch: async () => salesForStorage(await loadSalesLast30()) },
  { key: STRATEGY_KEY, minRole: "perm:all:reports,see_costs", fetch: () => loadStrategy() },
  { key: STRATEGY_CHAT_KEY, minRole: "perm:all:reports,see_costs", fetch: loadStrategyChat },
  { key: ZAKAT_KEY, minRole: "perm:all:reports,see_costs", fetch: loadZakat },
  { key: CASH_SESSIONS_KEY, minRole: "perm:cash_history", fetch: loadCashSessions },
];
