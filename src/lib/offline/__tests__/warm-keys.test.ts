import { subDays } from "date-fns";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The background warm-up must store EXACTLY what the page's own `useSnapshot` stores: the same key (from the same builder, called the
 * same way) and the same data (the same loader function). Both sides are imported here; nothing is spelled out twice.
 * Server actions are replaced by stubs that record their calls.
 */
const { calls, stub } = vi.hoisted(() => {
  const calls: Record<string, unknown[][]> = {};
  const record = (module: string, name: string) => async (...args: unknown[]) => ((calls[`${module}:${name}`] ??= []).push(args), {});
  /** The actions the tests assert on are recorded; the others are never called here. */
  const stub = (module: string, names: string[] = []) => ({ ...Object.fromEntries(names.map((n) => [n, record(module, n)])) });
  return { calls, stub };
});
vi.mock("server-only", () => ({}));
vi.mock("@/app/blink-cash/actions", () => stub("@/app/blink-cash/actions"));
vi.mock("@/app/blink-cash/wallet-actions", () => stub("@/app/blink-cash/wallet-actions"));
vi.mock("@/app/dashboard/actions", () => stub("@/app/dashboard/actions"));
vi.mock("@/app/earnings/actions", () => stub("@/app/earnings/actions", ["getEarnings"]));
vi.mock("@/app/flexy/actions", () => stub("@/app/flexy/actions"));
vi.mock("@/app/flexy/wallet/actions", () => stub("@/app/flexy/wallet/actions"));
vi.mock("@/app/inventory/actions", () => stub("@/app/inventory/actions"));
vi.mock("@/app/notifications/actions", () => stub("@/app/notifications/actions"));
vi.mock("@/app/orders/actions", () => stub("@/app/orders/actions", ["getOrders"]));
vi.mock("@/app/pricing/actions", () => stub("@/app/pricing/actions"));
vi.mock("@/app/product-discovery/actions", () => stub("@/app/product-discovery/actions", ["searchLibrary"]));
vi.mock("@/app/repairs/actions", () => stub("@/app/repairs/actions"));
vi.mock("@/app/repairs/purchases/actions", () => stub("@/app/repairs/purchases/actions"));
vi.mock("@/app/repairs/stats/actions", () => stub("@/app/repairs/stats/actions", ["getRepairStats"]));
vi.mock("@/app/reports/actions", () => stub("@/app/reports/actions"));
vi.mock("@/app/settings/invoice/actions", () => stub("@/app/settings/invoice/actions"));
vi.mock("@/app/settings/offline/actions", () => stub("@/app/settings/offline/actions"));
vi.mock("@/app/settings/profile/actions", () => stub("@/app/settings/profile/actions"));
vi.mock("@/app/settings/sync/review/actions", () => stub("@/app/settings/sync/review/actions"));
vi.mock("@/app/cash-sessions/actions", () => stub("@/app/cash-sessions/actions"));
vi.mock("@/app/settings/till/actions", () => stub("@/app/settings/till/actions"));
vi.mock("@/app/settings/users/actions", () => stub("@/app/settings/users/actions"));
vi.mock("@/app/stats/actions", () => stub("@/app/stats/actions"));
vi.mock("@/app/store/actions", () => stub("@/app/store/actions"));
vi.mock("@/app/store/customers/actions", () => stub("@/app/store/customers/actions"));
vi.mock("@/app/store/riders/actions", () => stub("@/app/store/riders/actions"));
vi.mock("@/app/stores/actions", () => stub("@/app/stores/actions"));
vi.mock("@/app/strategy/actions", () => stub("@/app/strategy/actions"));
vi.mock("@/app/zakat/actions", () => stub("@/app/zakat/actions"));

import { DEFAULT_PERIOD } from "@/lib/blink/types/dashboard";
import { PROFILE_SNAP_KEY } from "@/lib/offline/account-snapshots";
import { INVOICE_SNAP_KEY } from "@/lib/offline/invoice-profile";
import { NOTIFICATIONS_LIST_KEY } from "@/lib/offline/notification-reads";
import { OFFLINE_HOURS_SNAP_KEY } from "@/lib/offline/offline-hours-call";
import { REPAIRS_LIST_KEY, REPAIRS_MIN_ROLE, REPAIRS_PURCHASES_KEY, repairStatsKey } from "@/lib/offline/repairs-data";
import { DEFAULT_REPAIR_STATS_RANGE, loadPurchases, loadRepairList, repairStatsBounds } from "@/lib/offline/repairs-loaders";
import { AI_HISTORY_KEY, DASHBOARD_STORE_KEY, DEFAULT_STATS_RANGE, SALES_LAST30_KEY, STRATEGY_CHAT_KEY, STRATEGY_KEY, TODAY_KEY, TODAY_PROFIT_KEY, ZAKAT_KEY, dashboardKey, salesKey, statsKey } from "@/lib/offline/reports-keys";
import { CASH_WALLET_KEY, DEFAULT_EARNINGS_QUERY, DUES_KEY, EARNINGS_STORES_KEY, FLEXY_OVERVIEW_KEY, FLEXY_TILL_ROLES, FLEXY_WALLET_KEY, OWNER_ONLY, earningsKey, earningsQueryFromSearch, localDay } from "@/lib/offline/services";
import { loadCashWallet, loadDues, loadFlexyOverview, loadScopeStores, loadWalletOverview } from "@/lib/offline/services-loaders";
import { REVIEW_ISSUES_KEY, loadInvoiceProfile, loadNotificationsPage1, loadOfflineSettings, loadOwnerProfile, loadReviewItems, loadStaff, loadTillSettings } from "@/lib/offline/settings-loaders";
import { CASH_SESSIONS_KEY, loadCashSessions } from "@/lib/offline/cash-loaders";
import { TILL_SNAP_KEY } from "@/lib/offline/till-settings-call";
import { STAFF_SNAP_KEY } from "@/lib/offline/staff-snapshot";
import {
  loadDefaultLibrary,
  loadLibraryCategories,
  loadPricingReview,
  loadStoreCustomers,
  loadStoreRiders,
  loadStoreSettings,
  loadStoresList,
} from "@/lib/offline/stores-loaders";
import { DEFAULT_LIBRARY_KEY, DEFAULT_ORDERS_SCOPE, LIBRARY_CATEGORIES_KEY, PRICING_REVIEW_KEY, STORES_LIST_KEY, STORE_CUSTOMERS_KEY, STORE_RIDERS_KEY, STORE_SETTINGS_KEY, ordersKey } from "@/lib/offline/stores-snapshots";
import { loadAiHistory, loadStoreInfo, loadStrategyChat, loadZakat } from "@/lib/offline/reports-loaders";
import { repairsWarmers } from "@/lib/offline/warm/repairs";
import { reportsWarmers } from "@/lib/offline/warm/reports";
import { servicesWarmers } from "@/lib/offline/warm/services";
import { settingsWarmers } from "@/lib/offline/warm/settings";
import { storesWarmers } from "@/lib/offline/warm/stores";

const now = new Date(2026, 0, 31, 23, 40); // the last evening of a month, to catch a marker that rolls over
const byKey = (list: ReturnType<typeof storesWarmers>) => new Map(list.map((w) => [w.key, w]));
beforeEach(() => {
  for (const k of Object.keys(calls)) delete calls[k];
});

describe("warm-up keys and data equal the pages' (stores)", () => {
  it("each page's default key is warmed with the page's own loader", () => {
    const w = byKey(storesWarmers(now));
    // keys exactly as the pages read them
    const pageKeys = [STORES_LIST_KEY, STORE_SETTINGS_KEY, STORE_CUSTOMERS_KEY, STORE_RIDERS_KEY, ordersKey(DEFAULT_ORDERS_SCOPE), PRICING_REVIEW_KEY, LIBRARY_CATEGORIES_KEY, DEFAULT_LIBRARY_KEY];
    expect([...w.keys()].sort()).toEqual([...pageKeys].sort());
    expect(w.get(STORES_LIST_KEY)!.fetch).toBe(loadStoresList);
    expect(w.get(STORE_SETTINGS_KEY)!.fetch).toBe(loadStoreSettings);
    expect(w.get(STORE_CUSTOMERS_KEY)!.fetch).toBe(loadStoreCustomers);
    expect(w.get(STORE_RIDERS_KEY)!.fetch).toBe(loadStoreRiders);
    expect(w.get(PRICING_REVIEW_KEY)!.fetch).toBe(loadPricingReview);
    expect(w.get(LIBRARY_CATEGORIES_KEY)!.fetch).toBe(loadLibraryCategories);
    expect(w.get(DEFAULT_LIBRARY_KEY)!.fetch).toBe(loadDefaultLibrary);
  });
  it("the default library list is kept under the key the library browser reads, the orders under the page's opening scope", async () => {
    await storesWarmers(now).find((x) => x.key === ordersKey(DEFAULT_ORDERS_SCOPE))!.fetch();
    expect(calls["@/app/orders/actions:getOrders"]).toEqual([[DEFAULT_ORDERS_SCOPE]]);
    await loadDefaultLibrary();
    expect(calls["@/app/product-discovery/actions:searchLibrary"]).toEqual([["", undefined]]);
  });
});

describe("warm-up keys and data equal the pages' (services)", () => {
  it("the earnings key carries the same day / month / year marker as the page's, for the page's default query", () => {
    const page = earningsKey(earningsQueryFromSearch(new URLSearchParams()), localDay(now));
    const w = byKey(servicesWarmers(now));
    expect(page).toContain("month=2026-01");
    expect(w.has(page)).toBe(true);
    // a month later the marker moves with the clock (the same builder, called with that day)
    const later = new Date(2026, 1, 1, 8);
    expect(servicesWarmers(later).some((x) => x.key === earningsKey(earningsQueryFromSearch(new URLSearchParams()), localDay(later)))).toBe(true);
    expect(servicesWarmers(later).some((x) => x.key === page)).toBe(false);
  });
  it("the other keys, roles and loaders are the pages'", async () => {
    const w = byKey(servicesWarmers(now));
    expect(w.get(DUES_KEY)).toMatchObject({ minRole: OWNER_ONLY, fetch: loadDues });
    expect(w.get(EARNINGS_STORES_KEY)).toMatchObject({ minRole: OWNER_ONLY, fetch: loadScopeStores });
    expect(w.get(FLEXY_OVERVIEW_KEY)).toMatchObject({ minRole: FLEXY_TILL_ROLES, fetch: loadFlexyOverview });
    expect(w.get(FLEXY_WALLET_KEY)).toMatchObject({ minRole: OWNER_ONLY, fetch: loadWalletOverview });
    // The Blink Cash wallet is warmed whatever the flexy switch says: online orders credit it too.
    expect(w.get(CASH_WALLET_KEY)).toMatchObject({ minRole: OWNER_ONLY, fetch: loadCashWallet });
    expect(w.get(CASH_WALLET_KEY)?.feature).toBeUndefined();
    await w.get(earningsKey(DEFAULT_EARNINGS_QUERY, localDay(now)))!.fetch();
    expect(calls["@/app/earnings/actions:getEarnings"]).toEqual([[DEFAULT_EARNINGS_QUERY]]);
  });
});

describe("warm-up keys and data equal the pages' (repairs)", () => {
  it("the stats key is built by the page's builder, with the same clock, and the figures are asked for the same bounds", async () => {
    const w = byKey(repairsWarmers(now));
    expect(w.has(repairStatsKey(DEFAULT_REPAIR_STATS_RANGE, now))).toBe(true);
    expect(w.has(REPAIRS_LIST_KEY) && w.has(REPAIRS_PURCHASES_KEY)).toBe(true);
    expect(w.get(REPAIRS_LIST_KEY)).toMatchObject({ fetch: loadRepairList, minRole: REPAIRS_MIN_ROLE, feature: "repairs" });
    expect(w.get(REPAIRS_PURCHASES_KEY)).toMatchObject({ fetch: loadPurchases, minRole: REPAIRS_MIN_ROLE, feature: "repairs" });
    await w.get(repairStatsKey(DEFAULT_REPAIR_STATS_RANGE, now))!.fetch();
    expect(calls["@/app/repairs/stats/actions:getRepairStats"]).toEqual([[repairStatsBounds(DEFAULT_REPAIR_STATS_RANGE, now), -now.getTimezoneOffset()]]);
    // a different month, a different key: a January copy is never the February one
    expect(repairStatsKey(DEFAULT_REPAIR_STATS_RANGE, new Date(2026, 1, 1))).not.toBe(repairStatsKey(DEFAULT_REPAIR_STATS_RANGE, now));
  });
});

describe("warm-up keys and data equal the pages' (settings)", () => {
  it("each key and loader is the page's", () => {
    const w = byKey(settingsWarmers(now));
    expect(w.get(INVOICE_SNAP_KEY)).toMatchObject({ fetch: loadInvoiceProfile, minRole: "perm:any:settings,repairs" });
    expect(w.get(OFFLINE_HOURS_SNAP_KEY)).toMatchObject({ fetch: loadOfflineSettings, minRole: "perm:settings" });
    expect(w.get(TILL_SNAP_KEY)).toMatchObject({ fetch: loadTillSettings, minRole: "perm:settings" });
    expect(w.get(STAFF_SNAP_KEY)).toMatchObject({ fetch: loadStaff, minRole: "perm:staff_manage" });
    expect(w.get(REVIEW_ISSUES_KEY)).toMatchObject({ fetch: loadReviewItems, minRole: "perm:settings" });
    expect(w.get(PROFILE_SNAP_KEY)).toMatchObject({ fetch: loadOwnerProfile, minRole: "owner" });
    expect(w.get(NOTIFICATIONS_LIST_KEY)).toMatchObject({ fetch: loadNotificationsPage1, minRole: "perm:online_manage" });
    expect(w.size).toBe(7);
  });
});

describe("warm-up keys and data equal the pages' (reports)", () => {
  it("each key is the page's default view, the loaders are the pages'", () => {
    const w = byKey(reportsWarmers(now));
    expect(w.has(TODAY_KEY) && w.has(TODAY_PROFIT_KEY)).toBe(true);
    expect(w.get(statsKey(DEFAULT_STATS_RANGE))).toMatchObject({ minRole: "perm:reports" });
    expect(w.get(dashboardKey(DEFAULT_PERIOD))).toMatchObject({ minRole: "perm:all:reports,see_costs" });
    expect(w.get(DASHBOARD_STORE_KEY)!.fetch).toBe(loadStoreInfo);
    expect(w.get(AI_HISTORY_KEY)!.fetch).toBe(loadAiHistory);
    expect(w.get(STRATEGY_CHAT_KEY)!.fetch).toBe(loadStrategyChat);
    expect(w.get(ZAKAT_KEY)!.fetch).toBe(loadZakat);
    expect(w.has(STRATEGY_KEY)).toBe(true);
    expect(w.get(CASH_SESSIONS_KEY)).toMatchObject({ fetch: loadCashSessions, minRole: "perm:cash_history" });
    expect(w.size).toBe(11);
  });
  it("the sales history's default window (30 days back to today, as the page opens it) is the stable last-30 key", () => {
    const from = new Date(new Date(now).setDate(now.getDate() - 30)); // the page's own default window
    expect(salesKey(from, now, now)).toBe(SALES_LAST30_KEY);
    expect(salesKey(subDays(now, 30), now, now)).toBe(SALES_LAST30_KEY);
    expect(byKey(reportsWarmers(now)).has(SALES_LAST30_KEY)).toBe(true);
  });
});
