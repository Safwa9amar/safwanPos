import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { isRouteEnabled } from "@/lib/features";
import { PosLocalDb } from "@/lib/offline/db";
import { ROUTE_ACCESS, canSee } from "@/lib/offline/roles";
import {
  DEFAULT_EARNINGS_QUERY,
  DUES_KEY,
  FLEXY_TILL_ROLES,
  OWNER_ONLY,
  WIDEST_EARNINGS_QUERY,
  earningsKey,
  earningsQueryFromSearch,
  findDuesTx,
  findOperation,
  flexyOrdersKey,
  flexyRangeBounds,
  isDefaultEarnings,
  isWidestEarnings,
  localDay,
  onlinePaymentIdsToPrefetch,
  paymentKey,
} from "@/lib/offline/services";
import { putSnapshot, readSnapshotView, scrubSnapshots } from "@/lib/offline/snapshots";
import { shellCacheable, shellKeyOf, SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";
import { buildServicesArea } from "@/lib/offline/thin/services";
import { ONLINE_ONLY_CONTROLS } from "@/lib/offline/online-only-controls";
import { AREA_RESOURCES } from "@/locales/areas";
import type { ApiEarnings, DuesOverview, DuesTransaction } from "@/lib/blink/types/money";

let n = 0;
const newDb = () => new PosLocalDb(`services-${++n}`);

const tx = (id: string, method: string, createdAt: string, paymentId: string | null = null): DuesTransaction => ({ id, amount: 100, fees: 0, total: 100, method, status: "pending", rejectedReason: null, paymentId, storeId: null, storeName: null, createdAt });

describe("services snapshot keys", () => {
  const day = "2026-12-06";
  it("one earnings snapshot per period / scope combination", () => {
    const keys = [
      earningsKey({ period: "this_month", scope: "all" }, day),
      earningsKey({ period: "this_year", scope: "all" }, day),
      earningsKey({ period: "this_month", scope: "store-1" }, day),
      earningsKey({ period: "custom", from: "2026-01-01", to: "2026-02-01", scope: "all" }, day),
      earningsKey({ period: "custom", from: "2026-01-01", to: "2026-03-01", scope: "all" }, day),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe("services.earnings.month=2026-12&period=this_month");
    expect(keys[2]).toBe("services.earnings.month=2026-12&period=this_month&scope=store-1");
  });
  it("today and this week carry the local day, so yesterday's copy is never today's", () => {
    expect(earningsKey({ period: "today", scope: "all" }, "2026-12-06")).not.toBe(earningsKey({ period: "today", scope: "all" }, "2026-12-07"));
    expect(earningsKey({ period: "this_week", scope: "all" }, "2026-12-06")).not.toBe(earningsKey({ period: "this_week", scope: "all" }, "2026-12-07"));
    expect(earningsKey({ period: "this_month", scope: "all" }, "2026-12-06")).toBe(earningsKey({ period: "this_month", scope: "all" }, "2026-12-07"));
  });
  it("M7: this month and this year carry their month / year, so January's copy is not February's 'this month'", () => {
    expect(earningsKey({ period: "this_month", scope: "all" }, "2026-01-31")).not.toBe(earningsKey({ period: "this_month", scope: "all" }, "2026-02-01"));
    expect(earningsKey({ period: "this_month", scope: "all" }, "2026-01-02")).toBe(earningsKey({ period: "this_month", scope: "all" }, "2026-01-30"));
    expect(earningsKey({ period: "this_year", scope: "all" }, "2026-12-31")).not.toBe(earningsKey({ period: "this_year", scope: "all" }, "2027-01-01"));
    expect(earningsKey({ period: "this_year", scope: "all" }, "2026-01-05")).toBe(earningsKey({ period: "this_year", scope: "all" }, "2026-12-05"));
  });
  it("localDay is the local calendar day", () => {
    expect(localDay(new Date(2026, 11, 6, 23, 59))).toBe("2026-12-06");
    expect(localDay(new Date(2026, 0, 2, 0, 1))).toBe("2026-01-02");
  });
  it("reads the earnings filter from the URL like the server page did", () => {
    expect(earningsQueryFromSearch(new URLSearchParams(""))).toEqual(DEFAULT_EARNINGS_QUERY);
    expect(earningsQueryFromSearch(new URLSearchParams("period=this_year&scope=s1"))).toEqual({ period: "this_year", scope: "s1" });
    expect(earningsQueryFromSearch(new URLSearchParams("period=custom&from=2026-02-01&to=2026-01-01"))).toEqual({ period: "custom", from: "2026-01-01", to: "2026-02-01", scope: "all" });
    expect(earningsQueryFromSearch(new URLSearchParams("period=custom"))).toEqual(DEFAULT_EARNINGS_QUERY);
    expect(earningsQueryFromSearch(null)).toEqual(DEFAULT_EARNINGS_QUERY);
    expect(isDefaultEarnings(DEFAULT_EARNINGS_QUERY)).toBe(true);
    expect(isWidestEarnings(WIDEST_EARNINGS_QUERY)).toBe(true);
    expect(isWidestEarnings(DEFAULT_EARNINGS_QUERY)).toBe(false);
  });
  it("flexy history: one snapshot per view, the day only for today / week", () => {
    expect(flexyOrdersKey({ range: "today", kind: "", status: "" }, "2026-12-06")).not.toBe(flexyOrdersKey({ range: "today", kind: "", status: "" }, "2026-12-07"));
    expect(flexyOrdersKey({ range: "all", kind: "", status: "" }, "2026-12-06")).toBe(flexyOrdersKey({ range: "all", kind: "", status: "" }, "2026-12-07"));
    expect(flexyOrdersKey({ range: "all", kind: "topup", status: "pending" })).toBe("services.flexy.orders.kind=topup&range=all&status=pending");
    expect(flexyRangeBounds("all")).toEqual({});
    const w = flexyRangeBounds("week", new Date(2026, 11, 6, 12));
    expect(new Date(w.from!).getDate()).toBe(30);
  });
  it("payment keys carry the id", () => {
    expect(paymentKey("p1")).toBe("services.payment.p1");
  });
});

describe("lookups in the saved lists", () => {
  const overview = { totalDues: 0, commissionPercent: 0, stores: [], transactions: [tx("a", "ccp", "2026-01-01T00:00:00Z")] } as DuesOverview;
  it("finds a dues payment in the saved overview, never invents one", () => {
    expect(findDuesTx(overview, "a")?.id).toBe("a");
    expect(findDuesTx(overview, "zzz")).toBeNull();
    expect(findDuesTx(null, "a")).toBeNull();
    expect(findDuesTx(overview, null)).toBeNull();
  });
  it("finds an operation in the saved earnings", () => {
    const data = { operations: [{ id: "o1" }, { id: "o2" }] } as unknown as ApiEarnings;
    expect(findOperation(data, "o2")?.id).toBe("o2");
    expect(findOperation(data, "x")).toBeNull();
    expect(findOperation(undefined, "o1")).toBeNull();
  });
  it("prefetches the status page of recent ONLINE payments only, newest first, capped", () => {
    const txs = [tx("m1", "ccp", "2026-03-01T00:00:00Z", "p-m1"), tx("o1", "edahabia", "2026-01-01T00:00:00Z", "p1"), tx("o2", "cib", "2026-02-01T00:00:00Z", "p2"), tx("o3", "card", "2026-04-01T00:00:00Z", "p3")];
    expect(onlinePaymentIdsToPrefetch(txs)).toEqual(["p3", "p2", "p1"]);
    expect(onlinePaymentIdsToPrefetch(txs, 2)).toEqual(["p3", "p2"]);
  });
  it("uses the payment id (not the dues row id) and skips online rows without one", () => {
    const txs = [tx("row-a", "card", "2026-04-01T00:00:00Z", "pay-a"), tx("row-b", "cib", "2026-05-01T00:00:00Z", null)];
    expect(onlinePaymentIdsToPrefetch(txs)).toEqual(["pay-a"]);
  });
});

describe("roles: never weaker than the route's gate", () => {
  const gate = (path: string) => ROUTE_ACCESS.find((r) => path === r.path || path.startsWith(`${r.path}/`))!.roles;
  it("owner-only pages use the owner-only snapshot role", () => {
    for (const p of ["/blink-cash", "/blink-cash/pay", "/blink-cash/dues/x", "/earnings/operations/x", "/flexy/wallet"]) expect(gate(p)).toEqual(["owner"]);
    expect(canSee("manager", OWNER_ONLY)).toBe(false);
    expect(canSee("cashier", OWNER_ONLY)).toBe(false);
  });
  it("/flexy and /flexy/history: owner, manager, cashier (the repair role is out)", () => {
    expect(gate("/flexy")).toEqual(["owner", "manager", "cashier"]);
    expect(gate("/flexy/history")).toEqual(["owner", "manager", "cashier"]);
    expect(["owner", "manager", "cashier", "repair"].filter((r) => canSee(r, FLEXY_TILL_ROLES))).toEqual(["owner", "manager", "cashier"]);
  });
  it("owner-only money snapshots are deleted when a cashier or manager takes over the till", async () => {
    const db = newDb();
    await putSnapshot(db, DUES_KEY, { totalDues: 5 }, { minRole: OWNER_ONLY });
    await putSnapshot(db, "services.flexy.overview", { balance: 1 }, { minRole: FLEXY_TILL_ROLES });
    expect(await readSnapshotView(db, DUES_KEY, "cashier")).toBeNull();
    expect((await readSnapshotView(db, DUES_KEY, "owner"))?.data).toEqual({ totalDues: 5 });
    await scrubSnapshots(db, "cashier");
    expect(await db.snapshots.get(DUES_KEY)).toBeUndefined();
    expect(await db.snapshots.get("services.flexy.overview")).toBeDefined();
    await scrubSnapshots(db, "repair");
    expect(await db.snapshots.get("services.flexy.overview")).toBeUndefined();
  });
});

describe("thin registration (with the flexy switch off, as today)", () => {
  it("registers the 8 live pages and their item shells", () => {
    for (const p of ["/blink-cash", "/blink-cash/pay", "/blink-cash/transactions", "/earnings", "/earnings/operations"]) expect(shellKeyOf(p), p).toBe(p);
    expect(shellKeyOf("/blink-cash/dues/abc")).toBe("/blink-cash/dues/[id]");
    expect(shellKeyOf("/blink-cash/payments/abc")).toBe("/blink-cash/payments/[id]");
    expect(shellKeyOf("/earnings/operations/abc")).toBe("/earnings/operations/[id]");
  });
  it("static pages beside an item pattern are never matched as items, and the shell cache is documents only", () => {
    expect(shellKeyOf("/blink-cash/pay")).toBe("/blink-cash/pay");
    expect(shellKeyOf("/blink-cash/transactions")).toBe("/blink-cash/transactions");
    expect(shellKeyOf("/blink-cash/dues")).toBeNull();
    expect(shellKeyOf("/blink-cash/payments")).toBeNull();
    expect(shellKeyOf("/blink-cash/dues/a/b")).toBeNull();
    expect(shellKeyOf("/earnings/operations/")).toBe("/earnings/operations");
    expect(shellCacheable("/blink-cash/dues/abc", "")).toBe(true);
    expect(shellCacheable("/blink-cash/dues/abc", "?__rsc")).toBe(false);
    expect(shellCacheable("/earnings/operations/abc", "?__prefetch")).toBe(false);
  });
  it("warms the shells, including one per item pattern", () => {
    for (const p of ["/blink-cash", "/blink-cash/dues/shell", "/blink-cash/payments/shell", "/earnings/operations/shell"]) expect(SHELL_WARM_PATHS).toContain(p);
    for (const p of SHELL_WARM_PATHS.filter((x) => x.startsWith("/blink-cash") || x.startsWith("/earnings"))) expect(shellKeyOf(p), p).not.toBeNull();
  });
  it("registers NO flexy page while the feature switch is off: nothing is warmed or cached as a redirect", () => {
    for (const p of ["/flexy", "/flexy/history", "/flexy/wallet"]) {
      expect(isRouteEnabled(p)).toBe(false);
      expect(shellKeyOf(p), p).toBeNull();
      expect(SHELL_WARM_PATHS).not.toContain(p);
    }
  });
  it("with the switch on, the three flexy shells are registered and warmed (no other change needed)", () => {
    const on = buildServicesArea({ flexy: true });
    expect(on.list).toEqual(expect.arrayContaining(["/flexy", "/flexy/history", "/flexy/wallet"]));
    expect(on.warm).toEqual(expect.arrayContaining(["/flexy", "/flexy/history", "/flexy/wallet"]));
    const off = buildServicesArea({ flexy: false });
    expect(off.list.some((p) => p.startsWith("/flexy"))).toBe(false);
    expect(off.warm.some((p) => p.startsWith("/flexy"))).toBe(false);
    expect(off.items).toEqual(on.items);
  });
});

describe("online-only controls and strings of the area", () => {
  it("every control is registered once for the services part, none is a queued write", () => {
    const mine = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "services");
    expect(mine.length).toBeGreaterThanOrEqual(12);
    expect(new Set(mine.map((c) => c.id)).size).toBe(mine.length);
    for (const id of ["cash_pay_page", "cash_payment_cancel", "flexy_send_topup", "flexy_buy_cards", "flexy_history_reveal_key", "flexy_history_refresh_order", "flexy_wallet_topup"]) expect(mine.map((c) => c.id)).toContain(id);
  });
  it("the three area-services.json files carry the same keys, and every needs-internet message exists", () => {
    const en = Object.keys(AREA_RESOURCES.en).filter((k) => k.startsWith("services."));
    expect(Object.keys(AREA_RESOURCES.fr).filter((k) => k.startsWith("services.")).sort()).toEqual([...en].sort());
    expect(Object.keys(AREA_RESOURCES.ar).filter((k) => k.startsWith("services.")).sort()).toEqual([...en].sort());
    for (const k of ["services.asOf.amount", "services.asOf.balance", "services.asOf.status", "services.asOf.earnings", "services.needs.pay", "services.needs.topup", "services.needs.revealKey", "services.pay.offlineBody"]) expect(en).toContain(k);
    for (const l of ["en", "fr", "ar"] as const) expect((AREA_RESOURCES[l] as Record<string, string>)["services.asOf.amount"]).toContain("{{when}}");
  });
});
