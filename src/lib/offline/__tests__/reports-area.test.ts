import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { queueApiCall } from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { ONLINE_ONLY_CONTROLS, onlineOnlyFor } from "@/lib/offline/online-only-controls";
import {
  deleteReportCall,
  localAssessment,
  suggestionStatusCall,
  weeklyGoalCall,
  zakatAssessmentCall,
  zakatDeleteAssessmentCall,
  zakatDeletePaymentCall,
  zakatPaymentCall,
  zakatSettingsCall,
} from "@/lib/offline/reports-calls";
import { AI_HISTORY_KEY, SALES_LAST30_KEY, STRATEGY_CHAT_KEY, STRATEGY_KEY, ZAKAT_KEY, dashboardKey, otherDashboardPeriods, otherStatsRanges, salesKey, statsKey } from "@/lib/offline/reports-keys";
import { mergeSalesRows, rowFromJson, rowToJson, sliceSalesSnapshot, type SalesSnapshot } from "@/lib/offline/sales-history-local";
import { putSnapshot, readSnapshotView, scrubSnapshots } from "@/lib/offline/snapshots";
import type { SyncTransport } from "@/lib/offline/transport";
import type { WireResult } from "@/lib/offline/types";
import { THIN_AREAS, shellCacheable, shellKeyOf } from "@/lib/offline/thin-pages";
import type { LocalSale } from "@/lib/offline/types";
import type { ZakatOverview } from "@/lib/blink/types/zakat";
import type { Suggestion } from "@/lib/strategy";
import { AREA_RESOURCES } from "@/locales/areas";

let n = 0;
const newDb = () => new PosLocalDb(`reports-area-${++n}`);

const overview = (): ZakatOverview => ({
  today: "2026-12-06",
  settings: { hawl_date: "2026-12-01", calendar: "hijri", valuation: "cost", gold_price: null, include_receivables: true, deduct_supplier_debts: true },
  defaults: { gold_price: 10000, gold_price_source: "x", nisab_grams: 85, rates: { hijri: 0.025, gregorian: 0.02577 } },
  figures: { inventory_cost: 0, inventory_retail: 0, products_in_stock: 0, products_missing_cost: 0, receivables: 0, customers_owing: 0, supplier_debts: 0, suppliers_owed: 0, wallet: 0 },
  days_left: 360,
  assessments: [{ id: "a1", hawl_date: "2025-12-01", calendar: "hijri", valuation: "cost", inventory_value: 1, cash: 1, wallet: 0, receivables: 0, other_assets: 0, debts: 0, gold_price: 10000, nisab: 850000, zakatable_assets: 2, net_wealth: 2, rate: 0.025, zakat_due: 0, paid: 100, note: null, created_at: "c", updated_at: "u" }],
  payments: [{ id: "p1", assessment_id: "a1", amount: 100, paid_at: "2026-01-01", channel: "mosque", recipient: null, note: null, created_at: "c" }],
});

describe("snapshot keys", () => {
  it("one key per range / period, and the other ones to save in the background", () => {
    expect(statsKey("7d")).toBe("reports.stats.7d");
    expect(dashboardKey("this_week")).toBe("reports.dashboard.this_week");
    expect(otherStatsRanges("7d")).toEqual(["today", "30d", "this-month", "this-year"]);
    expect(otherDashboardPeriods("this_week")).toEqual(["today", "this_month", "this_year"]);
  });
  it("the default sales window has one stable key, any other range is keyed by its days", () => {
    const now = new Date(2026, 11, 6, 15);
    expect(salesKey(new Date(2026, 10, 6), new Date(2026, 11, 6), now)).toBe(SALES_LAST30_KEY);
    expect(salesKey(new Date(2026, 10, 1), new Date(2026, 11, 6), now)).toBe("reports.sales.from=2026-11-01&to=2026-12-06");
    expect(salesKey(undefined, undefined, now)).toBe("reports.sales.all");
  });
});

describe("queued writes (builders)", () => {
  it("deleting an AI report: DELETE /pos/reports/history/<id>, the row leaves the list", async () => {
    const db = newDb();
    await putSnapshot(db, AI_HISTORY_KEY, [{ id: "r1", title: "A" }, { id: "r2", title: "B" }], { minRole: "admin_repair" });
    const call = deleteReportCall("r1");
    expect(call).toMatchObject({ method: "DELETE", path: "/pos/reports/history/r1", label: { key: "reports.sync.delete_report" }, minRole: "perm:reports" });
    expect((await queueApiCall({ db, online: false, staffId: null }, call)).status).toBe("queued");
    expect((await db.outbox.toArray())[0].payload).toEqual({ method: "DELETE", path: "/pos/reports/history/r1" });
    expect((await readSnapshotView<{ id: string }[]>(db, AI_HISTORY_KEY, "repair"))!.data.map((r) => r.id)).toEqual(["r2"]);
    db.close();
  });
  it("zakat settings: PUT with the partial body, settings merged", async () => {
    const db = newDb();
    await putSnapshot(db, ZAKAT_KEY, overview(), { minRole: "admin" });
    await queueApiCall({ db, online: false, staffId: null }, zakatSettingsCall({ hawl_date: "2027-01-01", calendar: "gregorian" }));
    expect((await db.outbox.toArray())[0].payload).toEqual({ method: "PUT", path: "/pos/zakat/settings", body: { hawl_date: "2027-01-01", calendar: "gregorian" } });
    expect((await readSnapshotView<ZakatOverview>(db, ZAKAT_KEY, "manager"))!.data.settings).toMatchObject({ hawl_date: "2027-01-01", calendar: "gregorian", valuation: "cost" });
    db.close();
  });
  const input = { hawl_date: "2026-12-01", calendar: "hijri" as const, valuation: "cost" as const, inventory_value: 900000, cash: 100000, wallet: 0, receivables: 0, other_assets: 0, debts: 0, gold_price: 10000 };
  it("a new zakat year: POST, a temp row computed like the server, the temp id swapped for the real one", async () => {
    const db = newDb();
    await putSnapshot(db, ZAKAT_KEY, overview(), { minRole: "admin" });
    const call = zakatAssessmentCall(input, overview(), "tmp_1", "2026-12-06T10:00:00Z");
    expect(call.method).toBe("POST");
    expect(call.path).toBe("/pos/zakat/assessments");
    expect(call.tempIds).toEqual({ tmp_1: "assessment.id" });
    await queueApiCall({ db, online: false, staffId: null }, call);
    const rows = (await readSnapshotView<ZakatOverview>(db, ZAKAT_KEY, "owner"))!.data.assessments;
    expect(rows.map((r) => r.id)).toEqual(["a1", "tmp_1"]);
    expect(rows[1]).toMatchObject({ nisab: 850000, zakatable_assets: 1000000, net_wealth: 1000000, zakat_due: 25000, paid: 0 });
    db.close();
  });
  it("saving an existing year again replaces it in place (the server keeps one per date) and keeps what was paid", () => {
    const row = localAssessment({ ...input, hawl_date: "2025-12-01", cash: 5 }, overview(), "tmp_2", "now");
    expect(row).toMatchObject({ id: "a1", paid: 100, cash: 5, created_at: "c" });
    const call = zakatAssessmentCall({ ...input, hawl_date: "2025-12-01" }, overview(), "tmp_2", "now");
    expect(call.optimistic![0]).toMatchObject({ op: "update", id: "a1" });
    expect(call.tempIds).toBeUndefined();
  });
  it("a payment: POST with the server's body, appended, and the year's paid goes up; deleting it takes it back", async () => {
    const db = newDb();
    await putSnapshot(db, ZAKAT_KEY, overview(), { minRole: "admin" });
    const pay = { amount: 50, paid_at: "2026-12-06", channel: "direct" as const, assessment_id: "a1" };
    const call = zakatPaymentCall(pay, overview(), "tmp_p", "now");
    expect(call).toMatchObject({ method: "POST", path: "/pos/zakat/payments", body: pay, tempIds: { tmp_p: "payment.id" } });
    await queueApiCall({ db, online: false, staffId: null }, call);
    let view = (await readSnapshotView<ZakatOverview>(db, ZAKAT_KEY, "owner"))!.data;
    expect(view.payments.map((p) => p.id)).toEqual(["p1", "tmp_p"]);
    expect(view.assessments[0].paid).toBe(150);
    await queueApiCall({ db, online: false, staffId: null }, zakatDeletePaymentCall({ id: "p1", assessment_id: "a1", amount: 100 }, view));
    view = (await readSnapshotView<ZakatOverview>(db, ZAKAT_KEY, "owner"))!.data;
    expect(view.payments.map((p) => p.id)).toEqual(["tmp_p"]);
    expect(view.assessments[0].paid).toBe(50);
    expect((await db.outbox.orderBy("seq").toArray()).map((o) => (o.payload as { method: string; path: string }).path)).toEqual(["/pos/zakat/payments", "/pos/zakat/payments/p1"]);
    db.close();
  });
  it("deleting a year: DELETE /pos/zakat/assessments/<id>", () => {
    expect(zakatDeleteAssessmentCall("a1")).toMatchObject({ method: "DELETE", path: "/pos/zakat/assessments/a1", optimistic: [{ op: "remove", id: "a1" }] });
  });
  const suggestion: Suggestion = { id: "s1", store_id: "st", source: "chat", kind: "pricing", title: "T", body: "B", data: {}, status: "new", created_at: "c" };
  it("a suggestion status: PATCH /merchant/suggestions/<id>, patched in the plan and in the saved conversation", async () => {
    const db = newDb();
    await putSnapshot(db, STRATEGY_KEY, { suggestions: [suggestion] }, { minRole: "admin" });
    await putSnapshot(db, STRATEGY_CHAT_KEY, { messages: [{ id: "m1", role: "assistant", suggestion }] }, { minRole: "admin" });
    const call = suggestionStatusCall(suggestion, "applied", "m1");
    expect(call).toMatchObject({ method: "PATCH", path: "/merchant/suggestions/s1", body: { status: "applied" } });
    await queueApiCall({ db, online: false, staffId: null }, call);
    expect((await readSnapshotView<{ suggestions: Suggestion[] }>(db, STRATEGY_KEY, "manager"))!.data.suggestions[0].status).toBe("applied");
    expect((await readSnapshotView<{ messages: { suggestion: Suggestion }[] }>(db, STRATEGY_CHAT_KEY, "manager"))!.data.messages[0].suggestion.status).toBe("applied");
    db.close();
  });
  it("the weekly goal: PATCH /merchant/stores/<id> with the rounded whole number, merged into the plan", async () => {
    const db = newDb();
    await putSnapshot(db, STRATEGY_KEY, { weekly_goal: { goal: 0, current: 10 } }, { minRole: "admin" });
    const call = weeklyGoalCall("store-1", 1234.6);
    expect(call).toMatchObject({ method: "PATCH", path: "/merchant/stores/store-1", body: { weekly_goal: 1235 } });
    await queueApiCall({ db, online: false, staffId: null }, call);
    expect((await readSnapshotView<{ weekly_goal: { goal: number; current: number } }>(db, STRATEGY_KEY, "owner"))!.data.weekly_goal).toEqual({ goal: 1235, current: 10 });
    db.close();
  });
  it("a refused delete puts the report back (the engine answers rejected) and the call waits in the queue with its label", async () => {
    const db = newDb();
    await putSnapshot(db, AI_HISTORY_KEY, [{ id: "r1" }], { minRole: "admin_repair" });
    const r = await queueApiCall({ db, online: false, staffId: null }, deleteReportCall("r1"));
    if (r.status !== "queued") throw new Error("queued");
    expect((await readSnapshotView<{ id: string }[]>(db, AI_HISTORY_KEY, "owner"))!.data).toHaveLength(0);
    const beat = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 2, name: "Till 2", retired: false } };
    const transport: SyncTransport = {
      beat: async () => beat,
      push: async (body) => ({ server_now: beat.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "rejected", duplicate: false, code: "http_404", error: "Report not found" })) }),
      pull: async () => ({ server_now: beat.server_now, cursor: "c", tables: {} }),
    };
    await new SyncEngine(db, transport).syncOnce();
    expect(await db.outbox.get(r.opId)).toMatchObject({ status: "rejected", code: "http_404", label: { key: "reports.sync.delete_report" } });
    expect((await readSnapshotView<{ id: string }[]>(db, AI_HISTORY_KEY, "owner"))!.data).toHaveLength(1);
    db.close();
  });
});

describe("who may see the saved copies", () => {
  it("owner/manager figures are not served to a cashier and are scrubbed when the till changes hands", async () => {
    const db = newDb();
    await putSnapshot(db, ZAKAT_KEY, overview(), { minRole: "admin" });
    await putSnapshot(db, statsKey("7d"), { totalProfit: 1 }, { minRole: "admin_repair" });
    await putSnapshot(db, dashboardKey("today"), { tabs: [] }, { minRole: "admin" });
    expect(await readSnapshotView(db, ZAKAT_KEY, "cashier")).toBeNull();
    expect(await readSnapshotView(db, statsKey("7d"), "repair")).not.toBeNull();
    expect(await readSnapshotView(db, statsKey("7d"), "cashier")).toBeNull();
    expect(await readSnapshotView(db, dashboardKey("today"), "repair")).toBeNull();
    await scrubSnapshots(db, "cashier");
    expect(await db.snapshots.count()).toBe(0);
    db.close();
  });
});

describe("sales history, offline", () => {
  const server = (id: string, receiptNo: string, day: number, cancelled = false) =>
    rowFromJson({
      id,
      receiptNo,
      saleDate: new Date(2026, 11, day, 10).toISOString(),
      totalAmount: 100,
      discount: 0,
      paymentType: "CASH",
      amountPaid: 100,
      dueDate: null,
      customerId: null,
      cancellation: cancelled ? { at: new Date(2026, 11, day).toISOString(), byName: "x", reason: "mistake", note: null, refundCash: 100, refundCredit: 0 } : null,
      items: [],
      customer: null,
      cashier: null,
      user: { name: "Shop", companyProfile: {} as never },
    });
  const localSale = (id: string, receiptNo: string, day: number, extra: Partial<LocalSale> = {}) =>
    ({ id, receiptNo, saleDate: new Date(2026, 11, day, 12), totalAmount: 50, discount: 0, paymentType: "CASH", amountPaid: 50, dueDate: null, customerId: null, items: [], user: { name: "Shop", companyProfile: null }, customer: null, cashier: { name: "Amine" }, stockChanges: [], debt: 0, cancellation: null, userId: "u", cashierId: null, ...extra }) as unknown as LocalSale;
  const window = { from: new Date(2026, 11, 1), to: new Date(2026, 11, 6) };

  it("round-trips a row through JSON (dates are ISO strings in the saved copy)", () => {
    const row = server("a", "1", 3, true);
    const json = rowToJson(row);
    expect(typeof json.saleDate).toBe("string");
    expect(JSON.parse(JSON.stringify(json))).toEqual(json);
    expect(rowFromJson(json)).toEqual(row);
  });
  it("adds the sales of this till the server does not have, newest first, marked pending; never twice", () => {
    const { rows, pending } = mergeSalesRows([server("a", "1", 3), server("b", "2", 5)], [localSale("b", "2", 5), localSale("c", "3", 6), localSale("old", "0", 20)], window);
    expect(rows.map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect([...pending]).toEqual(["c"]);
  });
  it("a cancel made on this till shows even before the server confirms, and refused sales are left out", () => {
    const cancelled = { at: new Date(2026, 11, 5), reason: "mistake", note: null, byName: "Salim", balanceReduced: 0 };
    const { rows } = mergeSalesRows([server("a", "1", 3)], [localSale("a", "1", 3, { cancellation: cancelled }), localSale("r", "9", 4, { refused: { code: "x", error: "y" } })], window);
    expect(rows).toHaveLength(1);
    expect(rows[0].cancellation).toMatchObject({ byName: "Salim", reason: "mistake" });
  });
  it("answers a range never opened from the saved wider copy, and refuses one it does not cover", () => {
    const snap: SalesSnapshot = { from: new Date(2026, 10, 6).toISOString(), to: new Date(2026, 11, 6).toISOString(), rows: [rowToJson(server("a", "1", 3)), rowToJson(server("b", "2", 5))] };
    expect(sliceSalesSnapshot(snap, { from: new Date(2026, 11, 4), to: new Date(2026, 11, 6) })!.rows.map((r) => r.id)).toEqual(["b"]);
    expect(sliceSalesSnapshot(snap, { from: new Date(2026, 9, 1), to: new Date(2026, 11, 6) })).toBeNull();
  });
});

describe("thin pages and strings of the area", () => {
  const pages = ["/home", "/dashboard", "/stats", "/reports", "/reports/ai-history", "/reports/history", "/invoices", "/strategy", "/zakat"];
  it("registers the eight thin pages, cached as documents and warmed", () => {
    for (const p of pages) {
      expect(shellKeyOf(p), p).toBe(p);
      expect(shellCacheable(p, "")).toBe(true);
      expect(shellCacheable(p, "?__rsc")).toBe(false);
      expect(THIN_AREAS.reports.warm).toContain(p);
    }
    expect(shellKeyOf("/reports/sales")).toBeNull();
  });
  it("registers the controls that need internet, once each", () => {
    const ids = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "reports").map((c) => c.id);
    expect(ids).toEqual(["reports_ai_generate", "strategy_ai_chat", "history_cancel_server_sale", "history_return_items"]);
    expect(onlineOnlyFor("src/components/reports/reports-page-client.tsx")[0].reason).toBe("ai");
  });
  it("has the same keys in en, fr and ar", () => {
    const keys = (l: "en" | "fr" | "ar") => Object.keys(AREA_RESOURCES[l]).filter((k) => k.startsWith("reports.")).sort();
    expect(keys("fr")).toEqual(keys("en"));
    expect(keys("ar")).toEqual(keys("en"));
    expect(keys("en").length).toBeGreaterThan(10);
  });
});
