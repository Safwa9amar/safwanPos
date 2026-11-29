/**
 * Merchant dashboards view models for Blink POS.
 *
 * Wire = blink-server `GET /merchant/dashboard` (one store) and `GET /merchant/dashboard/global`
 * (every store of the owner). The server already builds the tab copy (headline, comment, findings,
 * tables, in English); the POS only translates the chrome around it (tab, period, column, ministat
 * and call-to-action labels) like the app. Pure helpers (no React / server-only): unit-testable.
 */

export type DashPeriod = "today" | "this_week" | "this_month" | "this_year";
export const DASH_PERIODS: DashPeriod[] = ["today", "this_week", "this_month", "this_year"];
export const DEFAULT_PERIOD: DashPeriod = "this_week";

export function parsePeriod(v: unknown): DashPeriod {
  return DASH_PERIODS.includes(v as DashPeriod) ? (v as DashPeriod) : DEFAULT_PERIOD;
}

export type DashTabKey = "revenue" | "orders" | "products" | "hours" | "ratings" | "bundles";
export type GlobalTabKey = "overview" | "revenue" | "orders" | "ratings" | "bundles";
export const CURRENT_TAB_ORDER: DashTabKey[] = ["revenue", "orders", "products", "hours", "ratings", "bundles"];
export const GLOBAL_TAB_ORDER: GlobalTabKey[] = ["overview", "revenue", "orders", "ratings", "bundles"];

export type Cta = "create_promo" | "set_hours" | "build_pack" | "reply" | "view_playbook" | "boost_store" | "open_reviews";

export interface DashHeadline {
  /** Uppercase label, e.g. "NET REVENUE · THIS WEEK". */
  label: string;
  /** Hero value: "324K Da", or text ("Bread"). */
  value: string;
  delta?: string;
  deltaDir?: "up" | "down";
  sub: string;
}

export interface DashInsight {
  heading: string;
  bullets: string[];
  recommendation: { text: string; cta: Cta };
}

export interface VBar {
  label: string;
  value: number;
  highlight?: boolean;
}
export interface HBar {
  label: string;
  value: number;
  display: string;
}

export interface DashTab {
  key: DashTabKey;
  headline: DashHeadline;
  miniStats?: { key: string; value: string }[];
  chartTitle: string;
  chartType: "vbars" | "hbars";
  vbars?: VBar[];
  hbars?: HBar[];
  aiComment: string;
  table: { columns: { key: string; align: "left" | "right" }[]; rows: string[][] };
  insight: DashInsight;
}

export type GlobalMetric = "revenue" | "orders" | "rating" | "bundle";

export interface GlobalTab {
  key: GlobalTabKey;
  headline: DashHeadline;
  leaderboardTitle: string;
  metric: GlobalMetric;
  aiComment: string;
  insight: DashInsight;
  tableMode: "comparison" | "single";
}

export interface ApiInStore {
  revenue: number;
  sales_count: number;
  avg_ticket: number;
}

export interface InStoreView {
  revenue: number;
  salesCount: number;
  avgTicket: number;
}

/** Per-store row of the global dashboard. `revenue` and `bundle` are in thousands of DZD. */
export interface GlobalStoreRow {
  id: string;
  name: string;
  revenue: number;
  orders: number;
  rating: number;
  bundle: number;
  /** Blink POS walk-in revenue, in DZD. */
  in_store_revenue: number;
}

export interface ApiDashboardResponse {
  tabs: DashTab[];
  in_store: ApiInStore;
}
export interface ApiGlobalDashboardResponse {
  tabs: GlobalTab[];
  in_store: ApiInStore;
  stores: GlobalStoreRow[];
}

export interface StoreDashboardData {
  period: DashPeriod;
  /** In tab order; tabs the server did not send are left out. */
  tabs: DashTab[];
  inStore: InStoreView;
}
export interface GlobalDashboardData {
  period: DashPeriod;
  tabs: GlobalTab[];
  stores: GlobalStoreRow[];
  inStore: InStoreView;
}

export function toInStoreView(raw: ApiInStore | null | undefined): InStoreView {
  return { revenue: raw?.revenue ?? 0, salesCount: raw?.sales_count ?? 0, avgTicket: raw?.avg_ticket ?? 0 };
}

/** Tabs keyed by `key`, in the app's swipe order (unknown / missing keys dropped). */
export function orderTabs<K extends string, T extends { key: K }>(order: K[], tabs: T[] | undefined): T[] {
  const byKey = new Map((tabs ?? []).map((t) => [t.key, t] as const));
  return order.flatMap((k) => {
    const tab = byKey.get(k);
    return tab ? [tab] : [];
  });
}

export function toStoreDashboard(period: DashPeriod, res: ApiDashboardResponse): StoreDashboardData {
  return { period, tabs: orderTabs(CURRENT_TAB_ORDER, res.tabs), inStore: toInStoreView(res.in_store) };
}

export function toGlobalDashboard(period: DashPeriod, res: ApiGlobalDashboardResponse): GlobalDashboardData {
  return {
    period,
    tabs: orderTabs(GLOBAL_TAB_ORDER, res.tabs),
    stores: res.stores ?? [],
    inStore: toInStoreView(res.in_store),
  };
}

// ─── Global leaderboard / table ─────────────────────────────────────

/** A leaderboard / table cell: the same units as the app (thousands of DZD as "12.5K", stars). */
export function formatMetric(metric: GlobalMetric, value: number): string {
  switch (metric) {
    case "revenue":
    case "bundle":
      return `${value}K`;
    case "orders":
      return value.toLocaleString("en-US");
    case "rating":
      return `${value.toFixed(1)}★`;
  }
}

/** Column key (under `dashboard.col.*`) of each metric. */
export const METRIC_COLUMN: Record<GlobalMetric, "revenue" | "orders" | "rating" | "bundles"> = {
  revenue: "revenue",
  orders: "orders",
  rating: "rating",
  bundle: "bundles",
};

export interface LeaderRow {
  id: string;
  rank: number;
  label: string;
  value: number;
  display: string;
}

/** Every store ranked descending by the tab's metric (ties keep the server order). */
export function leaderboard(stores: GlobalStoreRow[], metric: GlobalMetric): LeaderRow[] {
  return [...stores]
    .sort((a, b) => b[metric] - a[metric])
    .map((s, i) => ({ id: s.id, rank: i + 1, label: s.name, value: s[metric], display: formatMetric(metric, s[metric]) }));
}

/** Overview = full comparison (one column per metric); other tabs = store + that metric. */
export const COMPARISON_COLUMNS = ["store", "revenue", "orders", "rating", "bundles"] as const;

export function comparisonRows(stores: GlobalStoreRow[]): string[][] {
  return stores.map((s) => [
    s.name,
    formatMetric("revenue", s.revenue),
    formatMetric("orders", s.orders),
    formatMetric("rating", s.rating),
    formatMetric("bundle", s.bundle),
  ]);
}

// ─── Recommendation call-to-action targets ──────────────────────────

/** Where each recommendation opens in the POS (the app deep-links to its own screens). */
export const CTA_HREF: Record<Cta, string> = {
  create_promo: "/strategy",
  set_hours: "/store?tab=hours",
  build_pack: "/packs",
  reply: "/strategy",
  open_reviews: "/strategy",
  view_playbook: "/strategy",
  boost_store: "/strategy",
};

export const ctaHref = (cta: string): string => CTA_HREF[cta as Cta] ?? "/strategy";
