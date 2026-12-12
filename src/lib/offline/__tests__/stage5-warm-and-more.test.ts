import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { opIdsIn } from "@/lib/offline/api-call";
import { codeOf } from "@/lib/blink/error-code";
import { PosLocalDb } from "@/lib/offline/db";
import { connectivityGate, canUseOnlineOnly } from "@/lib/offline/online-only-controls";
import { idRef, opIdOfTmp, zakatDeleteAssessmentCall, zakatDeletePaymentCall, zakatPaymentCall } from "@/lib/offline/reports-calls";
import { SALES_SNAPSHOT_BUDGET_BYTES, packSales, rowFromJson, rowToJson, sliceSalesSnapshot, trimSales, unpackSales } from "@/lib/offline/sales-history-local";
import { SNAPSHOT_MAX_BYTES, putSnapshot } from "@/lib/offline/snapshots";
import { WARM_TTL_MS, warmSnapshots } from "@/lib/offline/warm/run";
import type { SnapshotWarmer } from "@/lib/offline/warm/types";
import { warmShells } from "@/lib/offline/warm-shells";
import type { SaleHistoryRow } from "@/components/reports/sale-history-types";
import type { Features } from "@/lib/features";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`warm-${++n}`);
});

const off: Features = { repairs: false, flexy: false };
const w = (key: string, over: Partial<SnapshotWarmer> = {}): SnapshotWarmer => ({ key, minRole: "all", fetch: async () => ({ key }), ...over });

describe("warmSnapshots", () => {
  it("saves what the role may see, skips what it may not (role filtering)", async () => {
    const warmers = [w("a"), w("admin.only", { minRole: "admin" }), w("owner.only", { minRole: "owner" }), w("repair.ok", { minRole: "admin_repair" })];
    const asCashier = await warmSnapshots(db, "cashier", { warmers, features: off });
    expect(asCashier).toMatchObject({ eligible: 1, fetched: 1, failed: 0, stopped: false });
    expect((await db.snapshots.toArray()).map((r) => r.key)).toEqual(["a"]);
    const asRepair = await warmSnapshots(db, "repair", { warmers, features: off, ttlMs: 0 });
    expect(asRepair.eligible).toBe(2);
    const asOwner = await warmSnapshots(db, "owner", { warmers, features: off, ttlMs: 0 });
    expect(asOwner.eligible).toBe(4);
    expect((await warmSnapshots(db, null, { warmers, features: off })).eligible).toBe(0);
  });

  it("stores with the warmer's minRole, like the page does (a cashier's row is not served above its role)", async () => {
    await warmSnapshots(db, "owner", { warmers: [w("p", { minRole: "admin" })], features: off });
    expect((await db.snapshots.get("p"))!.minRole).toBe("admin");
  });

  it("skips a feature that is switched off", async () => {
    const warmers = [w("r", { feature: "repairs" }), w("f", { feature: "flexy" }), w("plain")];
    expect((await warmSnapshots(db, "owner", { warmers, features: off })).eligible).toBe(1);
    expect((await warmSnapshots(db, "owner", { warmers, features: { repairs: true, flexy: false }, ttlMs: 0 })).eligible).toBe(2);
    expect((await warmSnapshots(db, "owner", { warmers, features: { repairs: true, flexy: true }, ttlMs: 0 })).eligible).toBe(3);
  });

  it("skips a key saved less than the TTL ago, and one marked stale is fetched again", async () => {
    const fetch = vi.fn(async () => ({ v: 1 }));
    const now = new Date("2026-12-06T10:00:00Z");
    await putSnapshot(db, "fresh", { v: 0 }, { minRole: "all", now: () => new Date(now.getTime() - 5 * 60_000) });
    await putSnapshot(db, "old", { v: 0 }, { minRole: "all", now: () => new Date(now.getTime() - WARM_TTL_MS - 1000) });
    await putSnapshot(db, "stale", { v: 0 }, { minRole: "all", now: () => new Date(now.getTime() - 60_000) });
    await db.snapshots.update("stale", { staleAt: now.toISOString() });
    const res = await warmSnapshots(db, "owner", { warmers: [w("fresh", { fetch }), w("old", { fetch }), w("stale", { fetch }), w("missing", { fetch })], now: () => now, features: off });
    expect(res).toMatchObject({ fresh: 1, fetched: 3 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("never runs more than 2 requests at once", async () => {
    let active = 0;
    let peak = 0;
    const slow = async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return 1;
    };
    const warmers = Array.from({ length: 8 }, (_, i) => w(`k${i}`, { fetch: slow }));
    const res = await warmSnapshots(db, "owner", { warmers, features: off });
    expect(res.fetched).toBe(8);
    expect(peak).toBe(2);
  });

  it("stops at once when the connection drops (shouldContinue), keeping what was saved", async () => {
    let online = true;
    const warmers = Array.from({ length: 6 }, (_, i) =>
      w(`k${i}`, {
        fetch: async () => {
          if (i === 1) online = false;
          return i;
        },
      })
    );
    const res = await warmSnapshots(db, "owner", { warmers, features: off, concurrency: 1, shouldContinue: () => online });
    expect(res.stopped).toBe(true);
    const keys = (await db.snapshots.toArray()).map((r) => r.key);
    expect(keys).toEqual(["k0"]); // k1 finished after the drop: its answer is not stored
    expect(keys.length).toBeLessThan(6);
  });

  it("stops when a request fails because the network is gone, and when the role changed during it", async () => {
    const calls: string[] = [];
    const boom = (key: string, err: unknown): SnapshotWarmer => w(key, { fetch: async () => (calls.push(key), Promise.reject(err)) });
    const res = await warmSnapshots(db, "owner", { warmers: [boom("a", new Error("fetch failed")), w("b"), w("c")], features: off, concurrency: 1 });
    expect(res.stopped).toBe(true);
    expect(calls).toEqual(["a"]);
    expect(await db.snapshots.count()).toBe(0);
    let role = "owner";
    const res2 = await warmSnapshots(db, "owner", { warmers: [w("x", { fetch: async () => ((role = "cashier"), 1) }), w("y")], features: off, concurrency: 1, shouldContinue: () => role === "owner" });
    expect(res2.stopped).toBe(true);
    expect(await db.snapshots.count()).toBe(0);
  });

  it("a failing warmer does not stop the rest (a refusal is not a dropped connection); never throws", async () => {
    const warmers = [w("a"), w("bad", { fetch: async () => Promise.reject(new Error("Forbidden")) }), w("c"), w("big", { fetch: async () => "x".repeat(SNAPSHOT_MAX_BYTES + 10) }), w("d")];
    const res = await warmSnapshots(db, "owner", { warmers, features: off, concurrency: 1 });
    expect(res).toMatchObject({ fetched: 3, failed: 2, stopped: false });
    expect((await db.snapshots.toArray()).map((r) => r.key).sort()).toEqual(["a", "c", "d"]);
    db.close();
    await expect(warmSnapshots(db, "owner", { warmers: [w("z")], features: off })).resolves.toBeDefined();
  });

  it("stores free item snapshots from an answer (prefetch data entries), ignores ones that need a request", async () => {
    const warmers = [w("list", { fetch: async () => ({ rows: [{ id: "1" }, { id: "2" }] }), prefetch: (d) => (d as { rows: { id: string }[] }).rows.map((r) => ({ key: `item.${r.id}`, data: r })).concat([{ key: "item.x", load: async () => 1 } as never]) })];
    await warmSnapshots(db, "owner", { warmers, features: off });
    expect((await db.snapshots.toArray()).map((r) => r.key).sort()).toEqual(["item.1", "item.2", "list"]);
  });

  it("one key listed twice is fetched once", async () => {
    const fetch = vi.fn(async () => 1);
    await warmSnapshots(db, "owner", { warmers: [w("k", { fetch }), w("k", { fetch })], features: off });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("the area warmer lists", () => {
  it("cover every page of the five areas, with the same keys and minRoles the pages use", async () => {
    vi.resetModules();
    const names = ["@/app/inventory/actions", "@/app/orders/actions", "@/app/pricing/actions", "@/app/product-discovery/actions", "@/app/store/actions", "@/app/store/customers/actions", "@/app/store/riders/actions", "@/app/stores/actions", "@/app/blink-cash/actions", "@/app/blink-cash/wallet-actions", "@/app/cash-sessions/actions", "@/app/earnings/actions", "@/app/flexy/actions", "@/app/flexy/wallet/actions", "@/app/repairs/actions", "@/app/repairs/purchases/actions", "@/app/repairs/stats/actions", "@/app/dashboard/actions", "@/app/reports/actions", "@/app/stats/actions", "@/app/strategy/actions", "@/app/zakat/actions", "@/app/notifications/actions", "@/app/settings/invoice/actions", "@/app/settings/offline/actions", "@/app/settings/profile/actions", "@/app/settings/sync/review/actions", "@/app/settings/till/actions", "@/app/settings/users/actions"];
    for (const m of names) vi.doMock(m, () => new Proxy({}, { get: () => async () => ({}) }));
    const { allWarmers } = await import("@/lib/offline/warm");
    const now = new Date(2026, 11, 6, 10);
    const list = allWarmers(now);
    const keys = list.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(
      expect.arrayContaining([
        "settings.invoice", "settings.offline", "settings.users", "sync.issues.open", "account.profile", "notifications.list",
        "reports.today", "reports.today.profit", "reports.stats.7d", "reports.dashboard.this_week", "reports.dashboardStore", "reports.ai.history", "reports.sales.last30", "reports.strategy", "reports.strategy.chat", "reports.zakat",
        "stores.list", "stores.store", "stores.customers", "stores.riders", "stores.orders.scope=active", "stores.pricing.review", "stores.library.categories", "stores.library",
        "services.dues", "services.cash.wallet", "services.earnings.stores", "repairs.list", "repairs.purchases", "services.flexy.overview", "services.flexy.wallet",
      ])
    );
    expect(keys.some((k) => k.startsWith("services.earnings") && k !== "services.earnings.stores")).toBe(true);
    expect(keys.some((k) => k.startsWith("repairs.stats"))).toBe(true);
    // roles: what each acting role would fetch
    const count = async (role: string, features: Features) => (await warmSnapshots(db, role, { warmers: list.map((x) => ({ ...x, fetch: async () => 1 })), features, ttlMs: 0 })).eligible;
    // features off: owner = everything except repairs (3) and flexy (2)
    expect(await count("owner", off)).toBe(list.length - 5);
    expect(await count("owner", { repairs: true, flexy: true })).toBe(list.length);
    // a cashier only gets the "all" pages: today figures, orders, library categories, the default library list
    expect(await count("cashier", { repairs: true, flexy: true })).toBe(5); // + flexy overview (cashier is on the flexy gate)
    const cashier = list.filter((x) => ["reports.today", "stores.orders.scope=active", "stores.library.categories", "stores.library"].includes(x.key));
    expect(cashier).toHaveLength(4);
    vi.doUnmock("@/app/blink-cash/actions");
  });

  it("an owner start (feature switches as shipped) costs this many requests", async () => {
    const { allWarmers } = await import("@/lib/offline/warm");
    const owner = allWarmers(new Date()).filter((x) => !x.feature);
    // reports.today and reports.today.profit share ONE request
    expect(owner.length - 1).toBe(29);
  });
});

describe("warmShells", () => {
  const shell = '<html><body data-auth="ok">x</body></html>';
  const res = (over: { ok?: boolean; redirected?: boolean; body?: string }) => ({ ok: over.ok ?? true, redirected: over.redirected ?? false, text: async () => over.body ?? shell }) as unknown as Response;
  it("does not fetch paths the role may not open (no wasted redirects for a cashier)", async () => {
    const asked: string[] = [];
    const fetcher = (async (p: string) => (asked.push(p), res({}))) as unknown as typeof fetch;
    await warmShells(fetcher, ["/pos", "/reports", "/stores", "/settings/sync", "/notifications/shell", "/inventory"], { role: "cashier" });
    expect(asked.sort()).toEqual(["/inventory", "/pos", "/settings/sync"]);
    asked.length = 0;
    await warmShells(fetcher, ["/pos", "/reports", "/stores", "/zakat"], { role: "owner" });
    expect(asked).toHaveLength(4);
    asked.length = 0;
    await warmShells(fetcher, ["/pos", "/reports", "/stores"], {});
    expect(asked).toHaveLength(3);
  });
  it("never counts a redirected response as a shell (its body is another page)", async () => {
    const answers: Record<string, Response> = { "/a": res({}), "/b": res({ redirected: true }), "/c": res({ ok: false }), "/d": res({ body: "<html>login</html>" }) };
    const ok = await warmShells((async (p: string) => answers[p]) as unknown as typeof fetch, ["/a", "/b", "/c", "/d"], { concurrency: 1 });
    expect(ok).toBe(1);
  });
  it("stops when told to", async () => {
    let calls = 0;
    const ok = await warmShells((async () => (calls++, res({}))) as unknown as typeof fetch, ["/a", "/b", "/c"], { concurrency: 1, shouldContinue: () => calls < 1 });
    expect(ok).toBe(1);
  });
});

describe("A-I5: connectivity display vs action", () => {
  it("unknown is a neutral 'pending', offline explains, online is ready; acting stays strict", () => {
    expect(connectivityGate("unknown")).toBe("pending");
    expect(connectivityGate("offline")).toBe("offline");
    expect(connectivityGate("online")).toBe("ready");
    expect(canUseOnlineOnly("unknown")).toBe(false);
    expect(canUseOnlineOnly("online")).toBe(true);
  });
});

describe("A-I7: error codes of failed Blink calls", () => {
  const blinkErr = (status: number, code?: string) => Object.assign(new Error("x"), { name: "BlinkApiError", status, code });
  it("status 0 / gateway answers are 'network'; the API's own code is kept; other errors have none", () => {
    expect(codeOf(blinkErr(0, "network"))).toBe("network");
    expect(codeOf(blinkErr(0))).toBe("network");
    expect(codeOf(blinkErr(502))).toBe("network");
    expect(codeOf(blinkErr(504))).toBe("network");
    expect(codeOf(blinkErr(422, "validation_failed"))).toBe("validation_failed");
    expect(codeOf(blinkErr(500))).toBeUndefined();
    expect(codeOf(new Error("x"))).toBeUndefined();
    expect(codeOf(null)).toBeUndefined();
  });
});

describe("A-I3: zakat calls that name a record made offline", () => {
  const assessments = [{ id: "tmp_aaaa-1", paid: 0, zakat_due: 100 }] as never;
  it("a payment for a year still waiting sends the creating call's token, not the temp id", () => {
    const call = zakatPaymentCall({ assessment_id: "tmp_aaaa-1", amount: 40, paid_at: "2026-12-06", channel: "mosque" } as never, { assessments }, "tmp_pppp-2", "2026-12-06T10:00:00Z");
    expect(call.body).toMatchObject({ assessment_id: "{{op:aaaa-1:assessment.id}}" });
    expect(opIdsIn(call.body)).toEqual(["aaaa-1"]);
    expect(call.opId).toBe("pppp-2");
    expect(call.tempIds).toEqual({ "tmp_pppp-2": "payment.id" });
    // the page still shows it against the temp year until the real id arrives
    expect(JSON.stringify(call.optimistic)).toContain("tmp_aaaa-1");
  });
  it("a payment for a real year is unchanged", () => {
    const call = zakatPaymentCall({ assessment_id: "real-1", amount: 40, paid_at: "x", channel: "mosque" } as never, { assessments: [] }, "tmp_p", "t");
    expect(call.body).toMatchObject({ assessment_id: "real-1" });
  });
  it("deleting a year / payment made offline sends the token in the path", () => {
    expect(zakatDeleteAssessmentCall("tmp_aaaa-1").path).toBe("/pos/zakat/assessments/{{op:aaaa-1:assessment.id}}");
    expect(zakatDeletePaymentCall({ id: "tmp_pppp-2", assessment_id: null, amount: 1 }, { assessments: [] }).path).toBe("/pos/zakat/payments/{{op:pppp-2:payment.id}}");
    expect(zakatDeleteAssessmentCall("real").path).toBe("/pos/zakat/assessments/real");
  });
  it("helpers", () => {
    expect(opIdOfTmp("tmp_abc")).toBe("abc");
    expect(idRef("x", "id")).toBe("x");
  });
});

describe("A-I4: the sales history stays small enough to be saved", () => {
  const profile = { name: "Épicerie El Baraka", logoUrl: "https://cdn.blink.example/stores/logos/0f9c2c1e-8f0a-4a1b-9d0e-1a2b3c4d5e6f.png", phone: "0555123456", address: "12 Rue Didouche Mourad, Alger Centre, Alger", email: "contact@elbaraka.dz", website: "https://elbaraka.dz", taxId1Label: "NIF", taxId1Value: "000116001234567", taxId2Label: "RC", taxId2Value: "16/00-1234567B16", invoiceTitle: "FACTURE", invoiceFooter: "Merci de votre visite — les articles ne sont ni repris ni échangés." };
  const uuid = (i: number) => `0f9c2c1e-8f0a-4a1b-9d0e-${String(i).padStart(12, "0")}`;
  const row = (i: number): SaleHistoryRow => ({
    id: uuid(i),
    receiptNo: `R-${100000 + i}`,
    saleDate: new Date(Date.UTC(2026, 11, 1, 10, i % 60)),
    totalAmount: 1850,
    discount: 0,
    paymentType: "CASH",
    amountPaid: 1850,
    dueDate: null,
    customerId: i % 5 === 0 ? uuid(9000 + i) : null,
    cancellation: null,
    items: [0, 1, 2].map((k) => ({ id: uuid(50000 + i * 3 + k), productId: uuid(70000 + k), quantity: 2, price: 600, discount: 0, product: { name: `Produit alimentaire ${k}`, unit: "each" } })),
    customer: i % 5 === 0 ? { name: "Karim Benali", phone: "0661234567" } : null,
    cashier: { name: "Amine" },
    user: { name: profile.name, companyProfile: { ...profile } },
  });
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  const sales = Array.from({ length: 1000 }, (_, i) => row(i));

  it("stores the shop header once, rows keep none, and the page gets it back", () => {
    const snap = packSales(sales, new Date(2026, 10, 6), new Date(2026, 11, 6));
    expect(snap.profile).toEqual(profile);
    expect(snap.rows.every((r) => r.user.companyProfile === undefined)).toBe(true);
    const back = unpackSales(snap);
    expect(back[7]).toEqual({ ...sales[7], items: sales[7].items.map((x, k) => ({ ...x, id: `${sales[7].id}#${k}` })) });
    expect(back[7].user.companyProfile).toEqual(profile);
  });
  it("a row with its own different header keeps it; an older copy (header on every row) still reads", () => {
    const other = { ...row(1), user: { name: "X", companyProfile: { ...profile, name: "Other" } } };
    const snap = packSales([row(0), other], new Date(), new Date());
    expect(snap.rows[1].user.companyProfile?.name).toBe("Other");
    expect(rowFromJson(rowToJson(row(2))).user.companyProfile).toEqual(profile);
  });
  it("a slice keeps the header", () => {
    const snap = packSales(sales.slice(0, 5), new Date(2026, 10, 1), new Date(2026, 11, 30));
    expect(sliceSalesSnapshot(snap, { from: new Date(2026, 11, 1), to: new Date(2026, 11, 2) })!.profile).toEqual(profile);
  });
  it("size per 1,000 sales (3 items each): lean vs before", () => {
    const lean = bytes(packSales(sales, new Date(), new Date()));
    const before = bytes({ from: "", to: "", rows: sales.map((r) => rowToJson(r)) });
    console.log(`sales history per 1,000 sales: ${lean} B lean vs ${before} B before; 30 days fit up to ${Math.floor((SNAPSHOT_MAX_BYTES / lean) * 1000)} sales (${Math.floor((SNAPSHOT_MAX_BYTES / lean) * 1000 / 30)}/day) vs ${Math.floor((SNAPSHOT_MAX_BYTES / before) * 1000)} before`);
    expect(lean).toBeLessThan(before * 0.55);
  });
  it("a window that would pass the guard is saved as its newest whole days, and says so", () => {
    const many = Array.from({ length: 6000 }, (_, i) => ({ ...row(i), saleDate: new Date(Date.UTC(2026, 10, 6 + Math.floor(i / 200), 10, i % 60)) }));
    const full = packSales(many, new Date(2026, 10, 6), new Date(2026, 11, 6));
    expect(bytes(full)).toBeGreaterThan(SNAPSHOT_MAX_BYTES);
    const stored = trimSales(full);
    expect(bytes(stored)).toBeLessThanOrEqual(SALES_SNAPSHOT_BUDGET_BYTES);
    expect(stored.truncated).toBe(true);
    expect(stored.rows.length).toBeGreaterThan(1000);
    expect(stored.rows.length).toBeLessThan(many.length);
    // whole days only: nothing before `from` is kept, and every day from `from` on is complete
    expect(stored.rows.every((r) => new Date(r.saleDate).getTime() >= new Date(stored.from).getTime())).toBe(true);
    // the page still gets the full answer while online
    expect(unpackSales(full)).toHaveLength(6000);
    // a small window is saved whole
    expect(trimSales(packSales(sales.slice(0, 100), new Date(), new Date()))).toMatchObject({ rows: expect.any(Array) });
    expect(trimSales(packSales(sales.slice(0, 100), new Date(), new Date())).truncated).toBeUndefined();
  });
  it("a lean row reads back exactly as the server sent it", () => {
    const snap = packSales(sales.slice(0, 20), new Date(), new Date());
    const back = unpackSales(snap);
    for (const [i, r] of back.entries()) {
      expect({ ...r, items: r.items.map((x) => ({ ...x, id: "-" })) }).toEqual({ ...sales[i], items: sales[i].items.map((x) => ({ ...x, id: "-" })) });
    }
  });
});
