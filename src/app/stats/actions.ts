"use server";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { getSession } from "@/lib/blink/session";

type DateRange = { from: Date; to: Date };

/** The shape every path out of {@link getStatsData} returns. */
type StatsResult = {
  error?: string;
  /** The API's own error code (`network` = Blink was unreachable). */
  code?: string;
  totalRevenue: number;
  totalSales: number;
  totalItemsSold: number;
  totalProfit: number;
  /** Units sold without a buy price: the profit excludes them. */
  uncostedUnits: number;
  revenueUncosted: number;
  salesChartData: { date: string; total: number }[];
  topProducts: { name: string; quantity: number }[];
  totalSuppliers: number;
  totalPurchaseOrders: number;
  totalPOCost: number;
  topSuppliers: { name: string; total: number }[];
};

const EMPTY_STATS: StatsResult = {
  totalRevenue: 0,
  totalSales: 0,
  totalItemsSold: 0,
  totalProfit: 0,
  uncostedUnits: 0,
  revenueUncosted: 0,
  salesChartData: [],
  topProducts: [],
  totalSuppliers: 0,
  totalPurchaseOrders: 0,
  totalPOCost: 0,
  topSuppliers: [],
};

interface ApiStats {
  total_revenue: number;
  total_sales: number;
  total_items_sold: number;
  total_profit: number;
  uncosted_units?: number;
  revenue_uncosted?: number;
  sales_chart_data: { date: string; total: number }[];
  top_products: { name: string; quantity: number }[];
  total_suppliers: number;
  total_purchase_orders: number;
  total_po_cost: number;
  top_suppliers: { name: string; total: number }[];
}

/**
 * Aggregate sales, profit and purchasing figures for the signed-in store.
 *
 * Computed in SQL by blink-server (`GET /pos/reports/stats`): revenue is net of the
 * sale discount, profit uses each line's cost snapshot and subtracts the period's expenses.
 * The store comes from the session token — never from an argument.
 */
export async function getStatsData(dateRange?: DateRange): Promise<StatsResult> {
  const session = await getSession();
  if (!session) {
    return { ...EMPTY_STATS, error: "You are not signed in." };
  }

  try {
    const s = await blinkFetch<ApiStats>("/pos/reports/stats", {
      query: { from: dateRange?.from.toISOString(), to: dateRange?.to.toISOString() },
    });
    return {
      totalRevenue: s.total_revenue,
      totalSales: s.total_sales,
      totalItemsSold: s.total_items_sold,
      totalProfit: s.total_profit,
      uncostedUnits: s.uncosted_units ?? 0,
      revenueUncosted: s.revenue_uncosted ?? 0,
      salesChartData: s.sales_chart_data,
      topProducts: s.top_products,
      totalSuppliers: s.total_suppliers,
      totalPurchaseOrders: s.total_purchase_orders,
      totalPOCost: s.total_po_cost,
      topSuppliers: s.top_suppliers,
    };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 403) {
      return { ...EMPTY_STATS, error: "You are not authorized to perform this action." };
    }
    console.error("Failed to fetch stats data:", error);
    return { ...EMPTY_STATS, error: "Failed to load statistics.", code: error instanceof BlinkApiError ? error.code : undefined };
  }
}

/**
 * Today's headline numbers for the home dashboard — open to every role (cashiers get
 * `totalProfit: null`; margins are not theirs to see).
 */
export async function getTodayStats(): Promise<{
  totalRevenue: number;
  totalSales: number;
  totalItemsSold: number;
  totalProfit: number | null;
} | null> {
  const session = await getSession();
  if (!session) return null;
  try {
    const s = await blinkFetch<{
      total_revenue: number;
      total_sales: number;
      total_items_sold: number;
      total_profit: number | null;
    }>("/pos/reports/today");
    return {
      totalRevenue: s.total_revenue,
      totalSales: s.total_sales,
      totalItemsSold: s.total_items_sold,
      totalProfit: s.total_profit,
    };
  } catch (error) {
    console.error("Failed to fetch today's stats:", error);
    return null;
  }
}

/**
 * Same figures as `getTodayStats`, but a failure is reported (with the API's error code) instead of `null`, so the offline
 * layer can keep showing the saved copy when Blink is unreachable. Used by the home page's `useSnapshot`.
 */
export async function fetchTodayStats(): Promise<
  | { totalRevenue: number; totalSales: number; totalItemsSold: number; totalProfit: number | null }
  | { error: string; code?: string }
> {
  const session = await getSession();
  if (!session) return { error: "You are not signed in.", code: "unauthenticated" };
  try {
    const s = await blinkFetch<{ total_revenue: number; total_sales: number; total_items_sold: number; total_profit: number | null }>("/pos/reports/today");
    return { totalRevenue: s.total_revenue, totalSales: s.total_sales, totalItemsSold: s.total_items_sold, totalProfit: s.total_profit };
  } catch (error) {
    return { error: "Failed to load today's figures.", code: error instanceof BlinkApiError ? error.code : undefined };
  }
}
