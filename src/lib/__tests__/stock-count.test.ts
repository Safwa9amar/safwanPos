import { describe, expect, it } from "vitest";

import {
  addOne, adjustmentFor, buildScope, defaultReason, diffRows, entryState, markApplied, markRestAsZero, parseSession, progress,
  resolveReason, setCounted, startSession, totals, type CountProduct,
} from "@/lib/stock-count";

const p = (id: string, o: Partial<CountProduct> = {}): CountProduct => ({
  id, name: id, barcodes: [`b-${id}`], stock: 10, minStock: 0, price: 100, unit: "EACH", image: null, category: "A", ...o,
});
const products = [p("a"), p("b", { category: "B", stock: 2, minStock: 5 }), p("c", { stock: -3 }), p("d", { stock: 0 })];
const start = (scope = { kind: "all" } as Parameters<typeof buildScope>[1]) =>
  startSession({ products, scope, blind: false, storeId: "s1", now: new Date("2026-01-01T00:00:00Z") });

describe("buildScope", () => {
  it("all, one category, or low / out / negative", () => {
    expect(buildScope(products, { kind: "all" })).toHaveLength(4);
    expect(buildScope(products, { kind: "category", category: "B" }).map((x) => x.id)).toEqual(["b"]);
    expect(buildScope(products, { kind: "low" }).map((x) => x.id)).toEqual(["b", "c", "d"]);
  });
});

describe("counting", () => {
  it("a product not touched is not counted; 0 is counted", () => {
    let s = start();
    expect(progress(s)).toEqual({ counted: 0, total: 4 });
    s = setCounted(s, "a", 0);
    expect(progress(s).counted).toBe(1);
    s = setCounted(s, "a", null);
    expect(progress(s).counted).toBe(0);
  });
  it("a scan adds 1, decimals are kept to 3, negatives and unknown ids are ignored", () => {
    let s = addOne(addOne(start(), "a"), "a");
    expect(s.counted.a).toBe(2);
    s = setCounted(s, "b", 1.23456);
    expect(s.counted.b).toBe(1.235);
    expect(setCounted(s, "b", -4).counted.b).toBe(0);
    expect(setCounted(s, "zzz", 4)).toBe(s);
  });
  it("mark the rest as 0 keeps what was counted", () => {
    const s = markRestAsZero(setCounted(start(), "a", 7));
    expect(s.counted).toEqual({ a: 7, b: 0, c: 0, d: 0 });
  });
});

describe("diffRows", () => {
  it("keeps only differences against the stock now, with value at till price", () => {
    let s = start();
    s = setCounted(setCounted(setCounted(s, "a", 10), "b", 5), "c", 0);
    const rows = diffRows(s, products);
    expect(rows.map((r) => [r.id, r.diff, r.value, r.reason])).toEqual([
      ["b", 3, 300, "found"],
      ["c", 3, 300, "found"],
    ]);
  });
  it("shows a shortage with the 'lost' reason", () => {
    const rows = diffRows(setCounted(start(), "a", 4), products);
    expect(rows[0]).toMatchObject({ diff: -6, value: -600, reason: "lost", changedSince: false });
  });
  it("re-reads the live stock: stock changed since counting", () => {
    const s = setCounted(start(), "a", 8);
    const live = products.map((x) => (x.id === "a" ? { ...x, stock: 8 } : x));
    expect(diffRows(s, live)).toEqual([]);
    const live2 = products.map((x) => (x.id === "a" ? { ...x, stock: 9 } : x));
    expect(diffRows(s, live2)[0]).toMatchObject({ expected: 10, now: 9, diff: -1, changedSince: true });
  });
  it("skips not counted, deleted and already applied products", () => {
    let s = setCounted(setCounted(start(), "a", 1), "b", 1);
    s = markApplied(s, "a", { diff: -9, value: -900, reason: "lost" });
    expect(diffRows(s, products.filter((x) => x.id !== "b"))).toEqual([]);
  });
  it("a chosen reason is used when it fits the direction, else the default", () => {
    expect(resolveReason("damaged", -1)).toBe("damaged");
    expect(resolveReason("damaged", 1)).toBe("found");
    expect(resolveReason("correction", 1)).toBe("correction");
    expect(defaultReason(-0.5)).toBe("lost");
    const s = { ...setCounted(start(), "a", 4), reasons: { a: "expired" } };
    expect(diffRows(s, products)[0].reason).toBe("expired");
  });
});

describe("totals", () => {
  it("surplus and shortage apart, shortage positive", () => {
    expect(totals([{ diff: 3, value: 300 }, { diff: -2, value: -200 }, { diff: -1.5, value: -150 }])).toEqual({
      surplusUnits: 3, shortageUnits: 3.5, surplusValue: 300, shortageValue: 350,
    });
    expect(totals([])).toEqual({ surplusUnits: 0, shortageUnits: 0, surplusValue: 0, shortageValue: 0 });
  });
});

describe("adjustmentFor", () => {
  it("is a difference in or out from the stock right now", () => {
    expect(adjustmentFor(12, 10, "found", " n ")).toEqual({ diff: 2, body: { direction: "in", qty: 2, sub_reason: "found", note: "n" } });
    expect(adjustmentFor(7, 10, "theft", "")).toEqual({ diff: -3, body: { direction: "out", qty: 3, sub_reason: "theft" } });
    expect(adjustmentFor(7, 10, "found", "")?.body).toMatchObject({ direction: "out", sub_reason: "lost" });
    expect(adjustmentFor(10, 10, "found", "")).toBeNull();
  });
});

describe("resume / discard", () => {
  it("offers to resume a saved count of this store, otherwise a fresh start", () => {
    const s = start();
    expect(entryState(JSON.parse(JSON.stringify(s)), "s1")).toEqual({ kind: "resume", session: s });
    expect(entryState(s, "other")).toEqual({ kind: "start" });
    expect(entryState(null, "s1")).toEqual({ kind: "start" });
    expect(entryState({ version: 1, storeId: "s1" }, "s1")).toEqual({ kind: "start" });
    expect(parseSession({ ...s, phase: "bogus" }, "s1")).toBeNull();
  });
});
