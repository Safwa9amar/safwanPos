import { describe, expect, it } from "vitest";

import { computeNeeds, OP_LINKS } from "@/lib/offline/op-links";
import { aliasSupplierPayload, SUPPLIER_ALIAS_SPECS, SUPPLIER_OP_LINKS } from "@/lib/offline/supplier-op-links";

const link = (k: string) => SUPPLIER_OP_LINKS[k];

describe("supplier op links", () => {
  it("is part of the one registry, next to the 3A kinds", () => {
    expect(Object.keys(SUPPLIER_OP_LINKS).every((k) => OP_LINKS[k] === SUPPLIER_OP_LINKS[k])).toBe(true);
    expect("product.create" in OP_LINKS && "stock.adjust" in OP_LINKS).toBe(true);
  });
  it("a payment creates itself and uses the supplier", () => {
    expect(link("supplier.payment.create").creates?.({ payment_id: "pay", supplier_id: "s" })).toEqual(["pay"]);
    expect(link("supplier.payment.create").refs?.({ payment_id: "pay", supplier_id: "s" })).toEqual(["s"]);
  });
  it("an order uses its supplier and every product, and says what stock it moves", () => {
    const p = { po_id: "po", supplier_id: "s", items: [{ product_id: "a", quantity: 2, cost_price: 1 }, { product_id: "b", quantity: 3, cost_price: 1 }], receive_now: true };
    expect(link("po.create").refs?.(p)).toEqual(["s", "a", "b"]);
    expect(link("po.create").movements?.(p, "b")).toEqual([{ qty: 3, reason: "purchase_receive", sub_reason: null, note: null }]);
    expect(link("po.create").movements?.({ ...p, receive_now: false }, "b")).toEqual([]);
  });
  it("receiving moves stock by product and uses the order", () => {
    const p = { po_id: "po", lines: [{ product_id: "a", received_now: 4 }] };
    expect(link("po.receive").refs?.(p)).toEqual(["po", "a"]);
    expect(link("po.receive").movements?.(p, "a")).toEqual([{ qty: 4, reason: "purchase_receive", sub_reason: null, note: null }]);
    expect(link("po.receive").movements?.(p, "z")).toEqual([]);
  });
  it("a direct purchase moves stock with its own reason", () => {
    const p = { purchase_id: "d", items: [{ product_id: "a", quantity: 6, cost_price: 1 }] };
    expect(link("directPurchase.create").movements?.(p, "a")).toEqual([{ qty: 6, reason: "direct_purchase", sub_reason: null, note: null }]);
  });
  it("copes with a missing or odd payload", () => {
    expect(link("po.create").refs?.(null)).toEqual([]);
    expect(link("po.receive").movements?.({}, "a")).toEqual([]);
  });
  it("an order made offline waits for the supplier and the product made offline (merged registry)", () => {
    const merged = { ...OP_LINKS, ...SUPPLIER_OP_LINKS };
    const links = (kind: string) => merged[kind];
    const waiting = [{ opId: "mk-s", kind: "supplier.create", payload: { supplier_id: "s" } }, { opId: "mk-p", kind: "product.create", payload: { product_id: "a" } }];
    const refs = links("po.create").refs?.({ supplier_id: "s", items: [{ product_id: "a" }] }) ?? [];
    const needs = waiting.filter((o) => (links(o.kind).creates?.(o.payload) ?? []).some((id) => refs.includes(id))).map((o) => o.opId);
    expect(needs).toEqual(["mk-s", "mk-p"]);
    expect(computeNeeds(waiting, "supplier.update", { supplier_id: "s" })).toEqual(["mk-s"]); // the registry now knows the supplier kinds
  });
  it("names where merged ids sit in a payload", () => {
    expect(SUPPLIER_ALIAS_SPECS["supplier.payment.create"]).toEqual([{ entity: "supplier", fields: ["supplier_id"] }]);
    expect(SUPPLIER_ALIAS_SPECS["directPurchase.create"]).toEqual([{ entity: "product", list: { field: "items", key: "product_id" } }]);
  });
  it("swaps a merged supplier and merged products, and leaves the payload alone when nothing matches", () => {
    const maps = { supplier: new Map([["s-old", "s-new"]]), product: new Map([["p-old", "p-new"]]) };
    const p = { po_id: "po", supplier_id: "s-old", items: [{ product_id: "p-old", quantity: 1 }, { product_id: "p2", quantity: 2 }] };
    expect(aliasSupplierPayload("po.create", p, maps)).toEqual({ po_id: "po", supplier_id: "s-new", items: [{ product_id: "p-new", quantity: 1 }, { product_id: "p2", quantity: 2 }] });
    expect(aliasSupplierPayload("po.create", p, { supplier: new Map(), product: new Map() })).toBe(p);
    expect(aliasSupplierPayload("po.receive", { po_id: "x", lines: [{ product_id: "p-old", received_now: 1 }] }, maps)).toEqual({ po_id: "x", lines: [{ product_id: "p-new", received_now: 1 }] });
    expect(aliasSupplierPayload("sale.create", p, maps)).toBe(p);
  });
});
