import { describe, expect, it } from "vitest";
import type { PurchaseProduct } from "@/lib/blink/types/purchase-order";
import {
  addOrMergeLine, balanceAfter, costTrend, detectIntent, isScannerChar, lineFromProduct, moveSelection,
  orderTotals, restoreDraftLines, stepQuantity, stockAfter, startingCost, validatePayment,
} from "../model";

const prod = (o: Partial<PurchaseProduct> = {}): PurchaseProduct => ({
  id: "p1", name: "Huile", image: null, barcode: "6133414000016", stock: 4, minStock: 10, unit: "each",
  costPrice: 1250, posPrice: 1400, lastCost: 1220, lastBoughtAt: null, ...o,
});

describe("detectIntent", () => {
  it("treats 6-14 digits as a scan", () => {
    expect(detectIntent("6133414000016")).toEqual({ kind: "scan", code: "6133414000016" });
    expect(detectIntent("123456")).toEqual({ kind: "scan", code: "123456" });
    expect(detectIntent("12345678901234")).toEqual({ kind: "scan", code: "12345678901234" });
  });
  it("folds Arabic-Indic digits", () => {
    expect(detectIntent("٦١٣٣٤١٤٠٠٠٠١٦")).toEqual({ kind: "scan", code: "6133414000016" });
  });
  it("ignores spaces inside a code", () => {
    expect(detectIntent(" 6133 4140 00016 ")).toEqual({ kind: "scan", code: "6133414000016" });
  });
  it("short digits, long digits and text are searches", () => {
    expect(detectIntent("12345").kind).toBe("search");
    expect(detectIntent("123456789012345").kind).toBe("search");
    expect(detectIntent("huile 5l")).toEqual({ kind: "search", q: "huile 5l" });
  });
  it("blank is empty", () => expect(detectIntent("   ")).toEqual({ kind: "empty" }));
});

describe("lines", () => {
  it("starts at last cost from supplier, else product cost, else 0", () => {
    expect(startingCost(prod())).toBe(1220);
    expect(startingCost(prod({ lastCost: null }))).toBe(1250);
    expect(startingCost(prod({ lastCost: null, costPrice: null }))).toBe(0);
  });
  it("adds new lines first and merges a rescan as +1", () => {
    const a = addOrMergeLine([], lineFromProduct(prod()));
    expect(a.quantity).toBe(1);
    const b = addOrMergeLine(a.lines, lineFromProduct(prod({ id: "p2", name: "Sucre" })));
    expect(b.lines.map((l) => l.productId)).toEqual(["p2", "p1"]);
    const c = addOrMergeLine(b.lines, lineFromProduct(prod()));
    expect(c.quantity).toBe(2);
    expect(c.lines.map((l) => l.productId)).toEqual(["p2", "p1"]);
    expect(c.lines).toHaveLength(2);
  });
  it("adds a custom quantity (usual products)", () => {
    expect(addOrMergeLine([], lineFromProduct(prod()), 6).lines[0].quantity).toBe(6);
  });
  it("totals, stock after, stepper floor", () => {
    const l = { ...lineFromProduct(prod()), quantity: 3, costPrice: 10.1 };
    expect(orderTotals([l])).toEqual({ total: 30.3, units: 3, count: 1 });
    expect(stockAfter(l)).toBe(7);
    expect(stepQuantity(1, -1)).toBe(1);
    expect(stepQuantity(2, 1)).toBe(3);
  });
});

describe("costTrend", () => {
  it("compares with the last cost", () => {
    expect(costTrend(10, null)).toBeNull();
    expect(costTrend(11, 10)).toBe("up");
    expect(costTrend(9, 10)).toBe("down");
    expect(costTrend(10.001, 10)).toBe("same");
  });
});

describe("payment", () => {
  it("full and credit need no amount", () => {
    expect(validatePayment("full", "", 100)).toEqual({ ok: true, payment: { mode: "full" } });
    expect(validatePayment("credit", undefined, 100)).toEqual({ ok: true, payment: { mode: "credit" } });
  });
  it("partial needs 0 < amount <= total", () => {
    expect(validatePayment("partial", "", 100)).toEqual({ ok: false, reason: "amount_required" });
    expect(validatePayment("partial", 0, 100)).toEqual({ ok: false, reason: "amount_required" });
    expect(validatePayment("partial", 100.01, 100)).toEqual({ ok: false, reason: "amount_too_high" });
    expect(validatePayment("partial", 40, 100)).toEqual({ ok: true, payment: { mode: "partial", amount: 40 } });
    expect(validatePayment("partial", 100, 100).ok).toBe(true);
  });
  it("balance before -> after", () => {
    expect(balanceAfter(12000, 5000, "credit", 0)).toBe(17000);
    expect(balanceAfter(12000, 5000, "full", 0)).toBe(12000);
    expect(balanceAfter(12000, 5000, "partial", 2000)).toBe(15000);
    expect(balanceAfter(12000, 5000, "partial", 9000)).toBe(12000);
  });
});

describe("keyboard", () => {
  it("moves the selection, clamped", () => {
    expect(moveSelection(-1, 1, 3)).toBe(0);
    expect(moveSelection(-1, -1, 3)).toBe(2);
    expect(moveSelection(2, 1, 3)).toBe(2);
    expect(moveSelection(0, -1, 3)).toBe(0);
    expect(moveSelection(1, 1, 0)).toBe(-1);
  });
  it("recognises scanner digits", () => {
    expect(isScannerChar("7")).toBe(true);
    expect(isScannerChar("٧")).toBe(true);
    expect(isScannerChar("a")).toBe(false);
    expect(isScannerChar("Enter")).toBe(false);
  });
});

describe("restoreDraftLines", () => {
  it("accepts the legacy draft shape with defaults", () => {
    const [l] = restoreDraftLines([{ productId: "a", name: "A", quantity: "2", costPrice: 5 }]);
    expect(l).toMatchObject({ productId: "a", quantity: 2, costPrice: 5, stock: 0, origin: "store", lastCost: null });
  });
  it("drops invalid rows and non-arrays", () => {
    expect(restoreDraftLines([{ productId: "", quantity: 1, costPrice: 1 }, null, { productId: "x", quantity: 0, costPrice: 1 }])).toEqual([]);
    expect(restoreDraftLines("nope")).toEqual([]);
  });
});
