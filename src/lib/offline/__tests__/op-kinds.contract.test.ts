import { describe, expect, it } from "vitest";

import { isCatalogKind, isMoneyKind } from "@/lib/offline/effects";
import { MAX_NEEDS, OP_LINKS, capNeeds, computeNeeds } from "@/lib/offline/op-links";

/**
 * Copied from the server's `src/validators/pos-sync.ts` (the `op` schema): kind is `z.string().min(1).max(60).regex(...)`,
 * needs `.max(100)`. A kind that breaks the pattern makes the server answer HTTP 400 for the whole push batch.
 * Keep in step with the server (letters of either case since the 2026-12 fix: `directPurchase.create`).
 */
const SERVER_KIND_REGEX = /^[a-zA-Z][a-zA-Z0-9_.]*$/;
const SERVER_KIND_MAX = 60;
const SERVER_NEEDS_MAX = 100;

/** EVERY kind the till can enqueue. A new kind must be added here (the next test fails if a known kind is missing). */
const TILL_KINDS = [
  "sale.create", "sale.cancel",
  "customer.create", "customer.update", "customer.delete", "customer.payment", "customer.writeoff", "customer.payment.void", "customer.remind",
  "expense.create", "expense.update", "expense.delete",
  "income.create", "income.update", "income.delete",
  "finance_category.create", "finance_category.update", "finance_category.delete",
  "product.create", "product.update", "product.delete", "category.save", "category.delete", "stock.adjust",
  "supplier.create", "supplier.update", "supplier.delete", "supplier.payment.create", "supplier.payment.update", "supplier.payment.delete",
  "po.create", "po.receive", "po.delete", "directPurchase.create", "directPurchase.delete",
  "invoice.create", "invoice.update",
  "sync.ping",
  // The one generic kind of the offline-pages work (api-call.ts): replays a Blink API call.
  "api.call",
];

describe("op kinds against the server's validator", () => {
  it.each(TILL_KINDS)("%s is accepted", (kind) => {
    expect(kind.length).toBeGreaterThanOrEqual(1);
    expect(kind.length).toBeLessThanOrEqual(SERVER_KIND_MAX);
    expect(kind).toMatch(SERVER_KIND_REGEX);
  });

  it("the list covers every kind the effects and link tables know", () => {
    const known = [...Object.keys(OP_LINKS)];
    for (const k of known) expect(TILL_KINDS).toContain(k);
    for (const k of TILL_KINDS) if (k !== "sale.create" && k !== "sale.cancel" && k !== "sync.ping" && k !== "api.call") expect(isMoneyKind(k) || isCatalogKind(k)).toBe(true);
  });
});

describe("needs", () => {
  it("never exceeds the server limit, keeping the most recent", () => {
    const waiting = Array.from({ length: 150 }, (_, i) => ({ opId: `op-${i}`, kind: "product.create", payload: { product_id: "p1" } }));
    const needs = computeNeeds(waiting, "product.update", { product_id: "p1" });
    expect(needs).toHaveLength(MAX_NEEDS);
    expect(MAX_NEEDS).toBeLessThanOrEqual(SERVER_NEEDS_MAX);
    expect(needs.at(-1)).toBe("op-149");
    expect(needs[0]).toBe("op-50");
    expect(capNeeds(["a"])).toEqual(["a"]);
  });
});
