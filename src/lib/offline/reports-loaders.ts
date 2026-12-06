import { endOfDay, endOfMonth, endOfYear, startOfDay, startOfMonth, startOfYear, subDays } from "date-fns";

import { getStoreDashboard } from "@/app/dashboard/actions";
import { getReportHistory, getSalesHistory } from "@/app/reports/actions";
import { getChatHistory, getStrategy } from "@/app/strategy/actions";
import { getZakat } from "@/app/zakat/actions";
import { fetchTodayStats, getStatsData } from "@/app/stats/actions";
import { getStore } from "@/app/store/actions";
import type { DashPeriod, StoreDashboardData } from "@/lib/blink/types/dashboard";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { toStoreCard } from "@/lib/blink/types/stores";
import { packSales, trimSales, type SalesSnapshot } from "@/lib/offline/sales-history-local";
import type { StatsRange } from "@/lib/offline/reports-keys";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";
import { todayHoursLabel } from "@/lib/store-hours";

/**
 * The fetchers of the reports pages, shared by the page (`useSnapshot`) and the background warm-up (`warm/reports.ts`), so both
 * store EXACTLY the same shape under the same key. Every one throws on failure (`ensureOk`), as `useSnapshot` requires.
 */

// ─── /stats ───

export type StatsData = {
  totalRevenue: number;
  totalSales: number;
  totalItemsSold: number;
  totalProfit: number;
  uncostedUnits?: number;
  revenueUncosted?: number;
  salesChartData: { date: string; total: number }[];
  topProducts: { name: string; quantity: number }[];
  totalSuppliers: number;
  totalPurchaseOrders: number;
  totalPOCost: number;
  topSuppliers: { name: string; total: number }[];
  error?: string;
};

/** The date bounds of a range, computed when asked (a till left open overnight must not keep reporting yesterday as "today"). */
export function dateRangeFor(key: StatsRange, now: Date = new Date()): { from: Date; to: Date } {
  switch (key) {
    case "today":
      return { from: startOfDay(now), to: endOfDay(now) };
    case "30d":
      return { from: subDays(startOfDay(now), 29), to: endOfDay(now) };
    case "this-month":
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case "this-year":
      return { from: startOfYear(now), to: endOfYear(now) };
    case "7d":
    default:
      return { from: subDays(startOfDay(now), 6), to: endOfDay(now) };
  }
}

/** One `GET /pos/reports/stats` for a range. */
export const loadStats = async (range: StatsRange): Promise<StatsData> => ensureOk(await getStatsData(dateRangeFor(range))) as StatsData;

// ─── /dashboard ───

export interface DashboardStoreInfo {
  name: string;
  logo: string | null;
  address: string;
  rating: number;
  reviewCount: number;
  /** Today's shifts ("08:00 - 22:00") or null when closed today. */
  hoursToday: string | null;
  deliveryTime: string | null;
}

/** The store card of the dashboard header, from `GET /merchant/stores/{id}`. */
export async function loadStoreInfo(): Promise<DashboardStoreInfo> {
  const res = ensureOk(await getStore());
  const s = res.store as unknown as ApiOwnedStore;
  const card = toStoreCard(s);
  return { name: card.name, logo: card.logo, address: card.address, rating: card.rating, reviewCount: card.reviewCount, hoursToday: todayHoursLabel(s.hours), deliveryTime: s.delivery_time?.trim() || null };
}

/** One period of `GET /merchant/dashboard`. */
export const loadPeriod = async (p: DashPeriod): Promise<StoreDashboardData> => ensureOk(await getStoreDashboard(p)).data;

// ─── /reports/history ───

/** The sales of a window (`GET /pos/reports/sales`) in the lean saved shape (see `packSales`). */
export async function loadSales(from: Date | undefined, to: Date | undefined): Promise<SalesSnapshot> {
  const { sales } = ensureOk(await getSalesHistory({ dateFrom: from, dateTo: to }));
  return packSales(sales ?? [], from ?? new Date(0), to ?? new Date());
}

/** The default window of the page: the last 30 days. */
export const loadSalesLast30 = (now: Date = new Date()): Promise<SalesSnapshot> => loadSales(subDays(now, 30), now);

/** What is saved of a window: all of it, or its newest days when it would pass the 2 MB guard (the page shows a note then). */
export const salesForStorage = (snap: SalesSnapshot): SalesSnapshot => trimSales(snap);

// ─── home: today's figures ───

type TodayAnswer = Exclude<Awaited<ReturnType<typeof fetchTodayStats>>, { error: string }>;
// The figures and the profit are two saved copies (different roles may see them) fed by ONE request.
let inflight: Promise<TodayAnswer> | null = null;
export const loadToday = (): Promise<TodayAnswer> => {
  if (!inflight) {
    inflight = fetchTodayStats()
      .then((r) => ensureOk(r) as TodayAnswer)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

// ─── /reports/ai-history ───

export interface ReportJson {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

/** Every saved AI report (dates as ISO strings). */
export async function loadAiHistory(): Promise<ReportJson[]> {
  const { reports } = ensureOk(await getReportHistory());
  return reports.map((r) => ({ id: r.id, title: r.title, content: r.content, createdAt: new Date(r.createdAt).toISOString() }));
}

// ─── /strategy ───

/** `onForbidden`: the page tells a 403 (the plan is not available) from other failures. */
export async function loadStrategy(onForbidden?: () => void) {
  const res = await getStrategy();
  if (!res.ok && res.code === "403") onForbidden?.();
  return ensureOk(res).strategy;
}
export const loadStrategyChat = async () => ({ messages: ensureOk(await getChatHistory()).messages });

// ─── /zakat ───

export async function loadZakat() {
  const res = ensureOk(await getZakat());
  if (!res.data) throw new SnapshotFetchError("Failed to load zakat.");
  return res.data;
}
