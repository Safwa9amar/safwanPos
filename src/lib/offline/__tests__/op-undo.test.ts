import { describe, expect, it } from "vitest";

import { applyPlan, isEmptyPlan, undoOrder, type TableState } from "@/lib/offline/op-undo";
import type { UndoPlan } from "@/lib/offline/stock-types";

const milk = { id: "p1", title: "Milk", stock: 10, category: "Dairy" };
const start = (): TableState => ({ products: { p1: { ...milk } }, categories: { Dairy: { id: "Dairy", name: "Dairy", product_count: 1 } } });

describe("applyPlan", () => {
  it("deletes, puts, patches, moves stock and reports the meta keys to forget", () => {
    const plan: UndoPlan = {
      deletes: [{ table: "categories", id: "Dairy" }],
      puts: [{ table: "products", row: { id: "p2", title: "Rice", stock: 1 } }],
      patches: [{ table: "products", id: "p1", fields: { title: "Whole milk" } }],
      stock: [{ productId: "p1", delta: -2.5 }],
      resetMeta: ["costsCursor"],
    };
    const { state, resetMeta } = applyPlan(start(), plan);
    expect(state.categories).toEqual({});
    expect(state.products.p2).toBeTruthy();
    expect(state.products.p1).toMatchObject({ title: "Whole milk", stock: 7.5 });
    expect(resetMeta).toEqual(["costsCursor"]);
  });
  it("does not touch the state it was given, and skips rows that are not there", () => {
    const s = start();
    applyPlan(s, { patches: [{ table: "products", id: "nope", fields: { title: "x" } }], stock: [{ productId: "nope", delta: 1 }], deletes: [{ table: "unknown", id: "a" }] });
    expect(s).toEqual(start());
    expect(applyPlan(s, { stock: [{ productId: "nope", delta: 1 }] }).state).toEqual(start());
  });
  it("keeps stock free of float residue and moves a balance", () => {
    const s: TableState = { products: { p1: { id: "p1", stock: 0.1 } }, suppliers: { s1: { id: "s1", balance: 0.1 } } };
    const out = applyPlan(s, { stock: [{ productId: "p1", delta: 0.2 }], balances: [{ table: "suppliers", id: "s1", delta: 0.2 }] }).state;
    expect([out.products.p1.stock, out.suppliers.s1.balance]).toEqual([0.3, 0.3]);
  });
});

describe("undoOrder", () => {
  it("lists the operations that have an undo plan, newest first, once", () => {
    const ops = [
      { opId: "a", seq: 1, undo: { stock: [] } },
      { opId: "b", seq: 3, undo: { stock: [] } },
      { opId: "c", seq: 2, undo: null },
      { opId: "d", seq: 4 },
    ];
    expect(undoOrder(ops, ["a", "b", "c", "d", "missing", "b"]).map((o) => o.opId)).toEqual(["b", "a"]);
  });
  it("knows an empty plan", () => {
    expect(isEmptyPlan({})).toBe(true);
    expect(isEmptyPlan({ deletes: [] })).toBe(true);
    expect(isEmptyPlan({ resetMeta: ["x"] })).toBe(false);
  });
});
