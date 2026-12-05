import { describe, expect, it } from "vitest";

import { applyPlan, type TableState } from "@/lib/offline/op-undo";
import {
  buildDirectPurchaseCreate, buildDirectPurchaseDelete, buildPurchaseOrderCreate, buildPurchaseOrderDelete, buildPurchaseOrderReceive,
  directCreateSchema, directDeleteSchema, poCreateSchema, poDeleteSchema, poReceiveSchema,
} from "@/lib/offline/purchase-payloads";
import type { LocalProductCost, LocalProductFull } from "@/lib/offline/stock-types";
import type { LocalDirectPurchase, LocalPurchaseOrder, LocalSupplier } from "@/lib/offline/supplier-types";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date("2026-12-06T10:00:00.000Z");
let k = 100;
const newId = () => u(++k);
const supplier = { id: u(2), name: "Acme", phone: "0550", balance: 100, status: "active", created_at: "c", updated_at: "u" } as LocalSupplier;
const milk: LocalProductFull = { id: u(3), title: "Milk", image: "", category: "", barcodes: ["1"], pos_price: null, price: 110, stock: 10, min_stock: 0, sale_unit: "each", updated_at: "u" };
const cost: LocalProductCost = { id: u(3), last_cost: 70, avg_cost: 70, value_at_cost: 700, unknown_qty: 0, next_expiry: null, updated_at: "u" };
const state = (): TableState => ({
  suppliers: { [supplier.id]: { ...supplier } }, products: { [milk.id]: { ...milk } }, product_costs: { [cost.id]: { ...cost } },
  purchase_orders: {}, supplier_payments: {}, direct_purchases: {},
});
function roundTrip(s: TableState, effect: Parameters<typeof applyPlan>[1], undo: Parameters<typeof applyPlan>[1]) {
  const after = applyPlan(s, effect).state;
  return { after, back: applyPlan(after, undo).state };
}
const create = (over: Partial<Parameters<typeof buildPurchaseOrderCreate>[0]["input"]> = {}) =>
  buildPurchaseOrderCreate({
    input: { supplierId: supplier.id, items: [{ productId: milk.id, quantity: 10, costPrice: 80 }], receiveNow: false, ...over },
    id: u(1), supplier, products: [milk], costs: [cost], now, newId,
  });

describe("purchase order create", () => {
  it("not received: nothing is charged and no stock moves", () => {
    const r = create();
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ po_id: u(1), supplier_id: supplier.id, expected_delivery_date: null, notes: null, items: [{ product_id: milk.id, quantity: 10, cost_price: 80 }] });
    expect(poCreateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(state(), r.effect, r.undo);
    expect(after.purchase_orders[u(1)]).toMatchObject({ status: "pending", total_cost: 800, supplier_id: supplier.id, order_date: now.toISOString() });
    expect((after.purchase_orders[u(1)] as unknown as LocalPurchaseOrder).items[0]).toMatchObject({ product_title: "Milk", received_quantity: 0, quantity: 10 });
    expect(after.suppliers[supplier.id].balance).toBe(100);
    expect(after.products[milk.id].stock).toBe(10);
    expect(back).toEqual(state());
  });
  it("received now with a partial payment follows the SQL, and undo restores everything", () => {
    const r = create({ receiveNow: true, payment: { mode: "partial", amount: 100 }, items: [{ productId: milk.id, quantity: 5, costPrice: 90 }] });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toMatchObject({ receive_now: true, payment: { mode: "partial", amount: 100 } });
    expect(poCreateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(state(), r.effect, r.undo);
    expect(after.products[milk.id].stock).toBe(15);
    expect(after.product_costs[cost.id].last_cost).toBe(90);
    expect(after.suppliers[supplier.id].balance).toBe(450); // 100 + 450 - 100
    expect(after.purchase_orders[u(1)]).toMatchObject({ status: "completed" });
    expect(back).toEqual(state());
  });
  it("full payment charges nothing net; credit charges everything; both are valid payloads", () => {
    const full = create({ receiveNow: true, payment: { mode: "full" } });
    const credit = create({ receiveNow: true, payment: { mode: "credit" } });
    if (!full.success || !credit.success) throw new Error("expected success");
    expect(full.payload).toMatchObject({ payment: { mode: "full" } });
    expect("amount" in (full.payload.payment ?? {})).toBe(false);
    expect(poCreateSchema.safeParse(full.payload).success && poCreateSchema.safeParse(credit.payload).success).toBe(true);
    expect(applyPlan(state(), full.effect).state.suppliers[supplier.id].balance).toBe(100);
    expect(applyPlan(state(), credit.effect).state.suppliers[supplier.id].balance).toBe(900);
  });
  it("received now without a payment choice is on credit", () => {
    const r = create({ receiveNow: true });
    if (!r.success) throw new Error("expected success");
    expect(r.payload.payment).toEqual({ mode: "credit" });
  });
  it("a payment is ignored unless the order is received now", () => {
    const r = create({ payment: { mode: "full" } });
    if (!r.success) throw new Error("expected success");
    expect("payment" in r.payload).toBe(false);
  });
  it("writes the received-now payment row under the id it sends as payment_id, and undoes it", () => {
    const r = create({ receiveNow: true, payment: { mode: "full" } });
    if (!r.success) throw new Error("expected success");
    const pid = (r.payload as { payment_id?: string }).payment_id!;
    expect(pid).toMatch(/^[0-9a-f-]{36}$/);
    expect(poCreateSchema.safeParse(r.payload).success).toBe(true);
    const rows = applyPlan(state(), r.effect).state.supplier_payments;
    expect(Object.keys(rows)).toEqual([pid]);
    expect(applyPlan(applyPlan(state(), r.effect).state, r.undo).state.supplier_payments).toEqual({});
  });
  it("a credit order has no payment id and no payment row", () => {
    const r = create({ receiveNow: true, payment: { mode: "credit" } });
    if (!r.success) throw new Error("expected success");
    expect("payment_id" in r.payload).toBe(false);
    expect(applyPlan(state(), r.effect).state.supplier_payments).toEqual({});
  });
  it("refuses a bad partial amount, no lines, a bad line, a missing supplier or product", () => {
    expect(create({ receiveNow: true, payment: { mode: "partial", amount: 0 } })).toEqual({ success: false, code: "invalid_amount" });
    expect(create({ receiveNow: true, payment: { mode: "partial", amount: 801 } })).toEqual({ success: false, code: "invalid_amount" });
    expect(create({ items: [] })).toEqual({ success: false, code: "empty_order" });
    expect(create({ items: [{ productId: milk.id, quantity: 0, costPrice: 1 }] })).toEqual({ success: false, code: "invalid_item" });
    expect(create({ items: [{ productId: milk.id, quantity: 1, costPrice: -1 }] })).toEqual({ success: false, code: "invalid_item" });
    expect(create({ items: [{ productId: "nope", quantity: 1, costPrice: 1 }] })).toMatchObject({ success: false, code: "product_not_found" });
    expect(buildPurchaseOrderCreate({ input: { supplierId: "x", items: [], receiveNow: false }, id: u(1), supplier: undefined, products: [], costs: [], now, newId })).toEqual({ success: false, code: "supplier_not_found" });
  });
  it("totals with cent rounding per line", () => {
    const r = create({ items: [{ productId: milk.id, quantity: 3, costPrice: 0.1 }, { productId: milk.id, quantity: 3, costPrice: 0.2 }] });
    if (!r.success) throw new Error("expected success");
    expect((applyPlan(state(), r.effect).state.purchase_orders[u(1)] as unknown as LocalPurchaseOrder).total_cost).toBe(0.9);
  });
});

describe("quantities are checked after rounding to 3 decimals", () => {
  it("refuses a quantity that rounds to zero, with the usual invalid_item error", () => {
    const r = buildPurchaseOrderCreate({ input: { supplierId: supplier.id, items: [{ productId: milk.id, quantity: 0.0004, costPrice: 80 }], receiveNow: false }, id: u(1), supplier, products: [milk], costs: [cost], now, newId });
    expect(r).toMatchObject({ success: false, error: "invalid_item" });
  });
});

describe("purchase order receive", () => {
  const pending = (): { po: LocalPurchaseOrder; s: TableState } => {
    const r = create();
    if (!r.success) throw new Error("expected success");
    const s = applyPlan(state(), r.effect).state;
    return { po: s.purchase_orders[u(1)] as unknown as LocalPurchaseOrder, s };
  };
  const lineFor = (po: LocalPurchaseOrder) => po.items[0].id;
  it("spreads one product over its several lines earliest first, exactly like the server, so the balance matches", () => {
    const po: LocalPurchaseOrder = {
      id: u(1), supplier_id: supplier.id, status: "pending", total_cost: 150, expected_delivery_date: null, notes: null, created_at: "c", updated_at: "u",
      items: [
        { id: u(11), product_id: milk.id, product_title: "Milk", quantity: 5, received_quantity: 0, cost_price: 10 },
        { id: u(12), product_id: milk.id, product_title: "Milk", quantity: 5, received_quantity: 0, cost_price: 20 },
      ],
    } as unknown as LocalPurchaseOrder;
    // The cashier ticks 3 on the SECOND line: the server gives them to the first (10 each).
    const a = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: u(12), receivedNow: 3 }], costs: [] });
    if (!a.success) throw new Error("expected success");
    expect(a.effect.balances).toEqual([{ table: "suppliers", id: supplier.id, delta: 30 }]);
    expect((a.effect.puts![0].row as unknown as LocalPurchaseOrder).items.map((x) => x.received_quantity)).toEqual([3, 0]);
    // 7 on the second line: 5 fill the first (50), 2 go to the second (40).
    const b = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: u(12), receivedNow: 7 }], costs: [] });
    if (!b.success) throw new Error("expected success");
    expect(b.effect.balances).toEqual([{ table: "suppliers", id: supplier.id, delta: 90 }]);
    expect(b.effect.stock).toEqual([{ productId: milk.id, delta: 7 }]);
    // More than both lines hold is refused, as the server does.
    const c = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: u(12), receivedNow: 11 }], costs: [] });
    expect(c.success).toBe(false);
  });
  it("names lines by product, charges what arrived, updates status and last cost", () => {
    const { po, s } = pending();
    const r = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: lineFor(po), receivedNow: 4, expiryDate: "2026-12-30" }], costs: [cost] });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ po_id: u(1), lines: [{ product_id: milk.id, received_now: 4, expiry_date: "2026-12-30" }] });
    expect(poReceiveSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(s, r.effect, r.undo);
    expect(after.purchase_orders[u(1)]).toMatchObject({ status: "partially_received" });
    expect((after.purchase_orders[u(1)] as unknown as LocalPurchaseOrder).items[0].received_quantity).toBe(4);
    expect([after.products[milk.id].stock, after.suppliers[supplier.id].balance, after.product_costs[cost.id].last_cost]).toEqual([14, 420, 80]);
    expect(back).toEqual(s);
  });
  it("the rest completes the order", () => {
    const { po, s } = pending();
    const first = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: lineFor(po), receivedNow: 4 }], costs: [] });
    if (!first.success) throw new Error("expected success");
    const s2 = applyPlan(s, first.effect).state;
    const po2 = s2.purchase_orders[u(1)] as unknown as LocalPurchaseOrder;
    const second = buildPurchaseOrderReceive({ po: po2, supplier: s2.suppliers[supplier.id] as unknown as LocalSupplier, lines: [{ itemId: lineFor(po), receivedNow: 6 }], costs: [] });
    if (!second.success) throw new Error("expected success");
    expect(applyPlan(s2, second.effect).state.purchase_orders[u(1)]).toMatchObject({ status: "completed" });
  });
  it("merges two entries for one line and refuses more than was ordered", () => {
    const { po } = pending();
    const merged = buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: lineFor(po), receivedNow: 2 }, { itemId: lineFor(po), receivedNow: 3 }], costs: [] });
    if (!merged.success) throw new Error("expected success");
    expect(merged.payload.lines).toEqual([{ product_id: milk.id, received_now: 5 }]);
    expect(buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: lineFor(po), receivedNow: 11 }], costs: [] })).toEqual({ success: false, code: "over_receive", detail: "Milk" });
  });
  it("refuses an empty receipt, an unknown line, a cancelled or missing order", () => {
    const { po } = pending();
    expect(buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: lineFor(po), receivedNow: 0 }], costs: [] })).toEqual({ success: false, code: "nothing_to_receive" });
    expect(buildPurchaseOrderReceive({ po, supplier, lines: [{ itemId: "zzz", receivedNow: 1 }], costs: [] })).toEqual({ success: false, code: "item_not_found" });
    expect(buildPurchaseOrderReceive({ po: undefined, supplier, lines: [], costs: [] })).toEqual({ success: false, code: "po_not_found" });
    expect(buildPurchaseOrderReceive({ po: { ...po, status: "cancelled" }, supplier, lines: [{ itemId: lineFor(po), receivedNow: 1 }], costs: [] })).toEqual({ success: false, code: "po_cancelled" });
  });
});

describe("purchase order delete", () => {
  it("only an untouched pending order", () => {
    const r = create();
    if (!r.success) throw new Error("expected success");
    const s = applyPlan(state(), r.effect).state;
    const po = s.purchase_orders[u(1)] as unknown as LocalPurchaseOrder;
    const d = buildPurchaseOrderDelete({ po });
    if (!d.success) throw new Error("expected success");
    expect(d.payload).toEqual({ po_id: u(1) });
    expect(poDeleteSchema.safeParse(d.payload).success).toBe(true);
    const { after, back } = roundTrip(s, d.effect, d.undo);
    expect(after.purchase_orders).toEqual({});
    expect(back).toEqual(s);
    expect(buildPurchaseOrderDelete({ po: { ...po, items: [{ ...po.items[0], received_quantity: 1 }] } })).toEqual({ success: false, code: "po_has_received" });
    expect(buildPurchaseOrderDelete({ po: { ...po, status: "completed" } })).toEqual({ success: false, code: "po_not_pending" });
    expect(buildPurchaseOrderDelete({ po: undefined })).toEqual({ success: false, code: "po_not_found" });
  });
});

describe("direct purchases", () => {
  const make = () =>
    buildDirectPurchaseCreate({ input: { storeName: " Corner shop ", items: [{ productId: milk.id, quantity: 6, costPrice: 150, newPosPrice: 190, expiryDate: "2027-01-01" }] }, id: u(9), products: [milk], costs: [cost], now, newId });
  it("raises stock, may set the till price and the last cost, and undoes cleanly", () => {
    const r = make();
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ purchase_id: u(9), vendor_name: "Corner shop", notes: null, items: [{ product_id: milk.id, quantity: 6, cost_price: 150, new_pos_price: 190, expiry_date: "2027-01-01" }] });
    expect(directCreateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(state(), r.effect, r.undo);
    expect(after.products[milk.id]).toMatchObject({ stock: 16, price: 190, pos_price: 190 });
    expect(after.product_costs[cost.id].last_cost).toBe(150);
    expect(after.direct_purchases[u(9)]).toMatchObject({ vendor_name: "Corner shop", total_cost: 900, purchase_date: now.toISOString() });
    expect(back).toEqual(state());
  });
  it("without a new price the price stays", () => {
    const r = buildDirectPurchaseCreate({ input: { items: [{ productId: milk.id, quantity: 1, costPrice: 5 }] }, id: u(9), products: [milk], costs: [], now, newId });
    if (!r.success) throw new Error("expected success");
    expect(applyPlan(state(), r.effect).state.products[milk.id]).toMatchObject({ stock: 11, price: 110 });
  });
  it("refuses no lines, a bad line, an unknown product", () => {
    expect(buildDirectPurchaseCreate({ input: { items: [] }, id: u(9), products: [milk], costs: [], now, newId })).toEqual({ success: false, code: "empty_order" });
    expect(buildDirectPurchaseCreate({ input: { items: [{ productId: milk.id, quantity: -1, costPrice: 1 }] }, id: u(9), products: [milk], costs: [], now, newId })).toEqual({ success: false, code: "invalid_item" });
    expect(buildDirectPurchaseCreate({ input: { items: [{ productId: "x", quantity: 1, costPrice: 1 }] }, id: u(9), products: [milk], costs: [], now, newId })).toMatchObject({ code: "product_not_found" });
  });
  it("deleting needs the stock it added to still be there", () => {
    const r = make();
    if (!r.success) throw new Error("expected success");
    const s = applyPlan(state(), r.effect).state;
    const dp = s.direct_purchases[u(9)] as unknown as LocalDirectPurchase;
    const d = buildDirectPurchaseDelete({ purchase: dp, products: [{ ...milk, stock: 16 }] });
    if (!d.success) throw new Error("expected success");
    expect(d.payload).toEqual({ purchase_id: u(9) });
    expect(directDeleteSchema.safeParse(d.payload).success).toBe(true);
    const { after, back } = roundTrip(s, d.effect, d.undo);
    expect(after.products[milk.id].stock).toBe(10);
    expect(after.direct_purchases).toEqual({});
    expect(back).toEqual(s);
    expect(buildDirectPurchaseDelete({ purchase: dp, products: [{ ...milk, stock: 2 }] })).toEqual({ success: false, code: "stock_too_low", detail: "Milk" });
    expect(buildDirectPurchaseDelete({ purchase: undefined, products: [] })).toEqual({ success: false, code: "purchase_not_found" });
  });
});
