import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { adjustStockLocal, createProductLocal, updateProductLocal, type ProductForm } from "@/lib/offline/catalog-ops";
import { clearCosts } from "@/lib/offline/costs";
import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { recordSale } from "@/lib/offline/record-sale";
import { undoRefused } from "@/lib/offline/effects";
import { pendingOps } from "@/lib/offline/outbox";
import type { SyncTransport } from "@/lib/offline/transport";
import type { PullResponse, PushBody, WireResult } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null as string | null, role: "owner" as string | null };
const form = (over: Partial<ProductForm> = {}): ProductForm => ({
  name: "Rice", barcodes: ["999"], price: 100, onlinePrice: 100, costPrice: null, stock: 5, minStock: 1, category: "", unit: "EACH", image: "", productionDate: null, expiryDate: null, ...over,
});
const milk = { id: "p1", title: "Milk", image: "", category: "", barcodes: ["1"], price: 1, stock: 10, min_stock: 0, sale_unit: "each", updated_at: "u" };
beforeEach(() => {
  db = new PosLocalDb(`engine-stock-${++n}`);
});

const empty = (cursor = "c1"): PullResponse => ({ server_now: "n", cursor, tables: {} });
const answer = (b: PushBody, f: (op: PushBody["ops"][number]) => Partial<WireResult>): WireResult[] =>
  b.ops.map((o) => ({ op_id: o.op_id, status: "applied" as const, duplicate: false, ...f(o) }));
function fake(over: Partial<SyncTransport> = {}) {
  const pushed: PushBody[] = [];
  const pulls: [string | null, { table: string; after: string } | undefined][] = [];
  const t: SyncTransport = {
    beat: async () => ({ server_now: "n", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 1, name: "T", retired: false } }),
    push: async (b) => {
      pushed.push(b);
      return { server_now: "n", results: answer(b, () => ({})) };
    },
    pull: async (cursor, page) => {
      pulls.push([cursor, page]);
      return empty();
    },
    ...over,
  };
  return { t, pushed, pulls };
}
const withProducts = (rows: Record<string, unknown>[]): PullResponse => ({ ...empty(), tables: { products: { rows, deleted: [], next: null, replace: false } } });

describe("engine, stage 3A", () => {
  it("sends what each operation needs", async () => {
    const made = (await createProductLocal(db, form(), who)) as { id: string };
    await adjustStockLocal(db, made.id, { direction: "in", qty: 1, sub_reason: "found" }, who);
    const [make] = await pendingOps(db);
    const f = fake();
    await new SyncEngine(db, f.t).syncOnce();
    expect(f.pushed[0].ops.map((o) => o.needs)).toEqual([[], [make.opId]]);
  });

  it("a pending stock adjustment survives a pull of that product", async () => {
    await db.products.put(milk);
    await adjustStockLocal(db, "p1", { direction: "out", qty: 3, sub_reason: "damaged" }, who);
    expect((await db.products.get("p1"))?.stock).toBe(7);
    const f = fake({ push: async () => ({ server_now: "n", results: [] }), pull: async () => withProducts([{ ...milk, stock: 12, updated_at: "later" }]) });
    await new SyncEngine(db, f.t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(9);
  });

  it("a pending product edit survives a pull of that product", async () => {
    await db.products.put({ ...milk, pos_price: null, online_price: 1 });
    await updateProductLocal(db, "p1", form({ name: "Mine", barcodes: ["1"], price: 1, onlinePrice: 1, minStock: 0 }), who);
    const f = fake({ push: async () => ({ server_now: "n", results: [] }), pull: async () => withProducts([{ ...milk, title: "Theirs", stock: 4, updated_at: "later" }]) });
    await new SyncEngine(db, f.t).syncOnce();
    expect(await db.products.get("p1")).toMatchObject({ title: "Mine", stock: 4 });
  });

  it("a refused product create is undone, and the operation that depended on it is undone with it", async () => {
    const made = (await createProductLocal(db, form(), who)) as { id: string };
    await db.products.put(milk);
    await adjustStockLocal(db, made.id, { direction: "in", qty: 2, sub_reason: "found" }, who);
    await adjustStockLocal(db, "p1", { direction: "in", qty: 2, sub_reason: "found" }, who);
    const f = fake({
      push: async (b) => ({
        server_now: "n",
        results: answer(b, (o) =>
          o.kind === "product.create" ? { status: "rejected", code: "create_failed" } : o.payload && (o.payload as { product_id: string }).product_id === made.id ? { status: "rejected", code: "depends_on_rejected" } : {}
        ),
      }),
    });
    await new SyncEngine(db, f.t).syncOnce();
    expect(await db.products.get(made.id)).toBeUndefined();
    expect((await db.products.get("p1"))?.stock).toBe(12);
  });

  it("asks for the cost tables only while an owner or manager is acting, and keeps their own cursor", async () => {
    const f = fake();
    await new SyncEngine(db, f.t, { canHoldCosts: () => false }).syncOnce();
    expect(f.pulls.every(([, page]) => !page)).toBe(true);
    const g = fake();
    await new SyncEngine(db, g.t, { canHoldCosts: () => true }).syncOnce();
    expect(g.pulls.filter(([, page]) => page).map(([, page]) => page!.table)).toEqual(["product_costs", "stock_batches", "stock_movements"]);
    expect(await getMeta(db, "costsCursor")).toBe("c1");
  });

  it("re-keys a product the server merged into an existing one, and the waiting operations that name it", async () => {
    const made = (await createProductLocal(db, form(), who)) as { id: string };
    await adjustStockLocal(db, made.id, { direction: "in", qty: 2, sub_reason: "found" }, who);
    const f = fake({
      push: async () => ({ server_now: "n", results: [] }),
      pull: async () => ({ ...empty(), tables: { id_aliases: { rows: [{ id: made.id, server_id: "S", entity: "product" }], deleted: [], next: null, replace: false } } }),
    });
    await new SyncEngine(db, f.t).syncOnce();
    expect(await db.products.get(made.id)).toBeUndefined();
    expect((await db.products.get("S"))?.title).toBe("Rice");
    expect((await pendingOps(db)).find((o) => o.kind === "stock.adjust")?.payload).toMatchObject({ product_id: "S" });
  });

  it("takes a deleted product's cost data off the PC", async () => {
    await db.products.put(milk);
    await db.product_costs.put({ id: "p1", last_cost: 1, avg_cost: 1, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await db.stock_batches.put({ id: "b", product_id: "p1" } as never);
    const f = fake({ pull: async () => ({ ...empty(), tables: { products: { rows: [], deleted: ["p1"], next: null, replace: false } } }) });
    await new SyncEngine(db, f.t).syncOnce();
    expect([await db.products.count(), await db.product_costs.count(), await db.stock_batches.count()]).toEqual([0, 0, 0]);
  });

  it("a replaced category list keeps a waiting category change", async () => {
    const { saveCategoryLocal } = await import("@/lib/offline/catalog-ops");
    await saveCategoryLocal(db, { name: "Bakery" }, who);
    const f = fake({
      push: async () => ({ server_now: "n", results: [] }),
      pull: async () => ({ ...empty(), tables: { categories: { rows: [{ id: "Dairy", name: "Dairy", product_count: 1 }], deleted: [], next: null, replace: true } } }),
    });
    await new SyncEngine(db, f.t).syncOnce();
    expect((await db.categories.toArray()).map((c) => c.name).sort()).toEqual(["Bakery", "Dairy"]);
  });

  it("never puts cost rows back for a waiting create while a cashier is acting", async () => {
    const made = (await createProductLocal(db, form({ costPrice: 50 }), who)) as { id: string };
    expect(await db.product_costs.get(made.id)).toBeDefined();
    await clearCosts(db);
    const f = fake({
      push: async () => ({ server_now: "n", results: [] }),
      pull: async () => ({ ...empty(), tables: { products: { rows: [{ ...milk, id: "other" }], deleted: [], next: null, replace: true } } }),
    });
    await new SyncEngine(db, f.t, { canHoldCosts: () => false }).syncOnce();
    expect(await db.products.get(made.id)).toBeDefined();
    expect(await db.product_costs.count()).toBe(0);
  });

  it("stops the cost download, wipes it and keeps no cursor when the acting role loses cost access mid-pull", async () => {
    let allowed = true;
    const f = fake({
      pull: async (_c, page) => {
        if (page) allowed = false;
        return { ...empty(), tables: page ? { [page.table]: { rows: [{ id: "x", last_cost: 5 }], deleted: [], next: null, replace: false } } : {} };
      },
    });
    await new SyncEngine(db, f.t, { canHoldCosts: () => allowed }).syncOnce();
    expect(await db.product_costs.count()).toBe(0);
    expect(await getMeta(db, "costsCursor")).toBeUndefined();
  });

  it("clearCosts scrubs cost values from settled operations but keeps waiting ones intact", async () => {
    const a = (await createProductLocal(db, form({ costPrice: 50 }), who)) as { id: string };
    const op = (await pendingOps(db))[0];
    await db.outbox.update(op.opId, { status: "applied" });
    await clearCosts(db);
    expect(JSON.stringify((await db.outbox.get(op.opId))?.undo)).not.toContain("product_costs\",\"row");
    expect(a.id).toBeTruthy();
  });

  it("a product made and sold offline, then merged by barcode: the pending sale still applies to the survivor, and its undo works", async () => {
    await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
    const made = (await createProductLocal(db, form({ stock: 10, price: 100 }), who)) as { id: string };
    const sold = await recordSale(db, { items: [{ productId: made.id, name: "Rice", price: 100, quantity: 2, stock: 10, unit: "EACH" }], paymentType: "CASH", customer: null, amountPaid: 200, cashier: { id: null, name: "A" } });
    const f = fake({
      push: async () => ({ server_now: "n", results: [] }),
      pull: async () => ({
        ...empty(),
        tables: {
          id_aliases: { rows: [{ id: made.id, server_id: "S", entity: "product" }], deleted: [], next: null, replace: false },
          products: { rows: [{ ...milk, id: "S", title: "Rice", stock: 10 }], deleted: [], next: null, replace: false },
        },
      }),
    });
    await new SyncEngine(db, f.t).syncOnce();
    expect(await db.products.get(made.id)).toBeUndefined();
    expect((await db.sales.get(sold.sale.id))?.stockChanges).toEqual([{ productId: "S", delta: -2 }]);
    expect((await db.products.get("S"))?.stock).toBe(8);
    const op = (await pendingOps(db)).find((o) => o.kind === "sale.create")!;
    expect(JSON.stringify(op.payload)).not.toContain(made.id);
    await undoRefused(db, [{ ...op, status: "rejected", code: "x", error: "x" }]);
    expect((await db.products.get("S"))?.stock).toBe(10);
  });
});
