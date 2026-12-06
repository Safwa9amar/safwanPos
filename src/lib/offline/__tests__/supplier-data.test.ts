import { describe, expect, it } from "vitest";

import { balancesAfter, orderCharged, suppliersOverview, directPurchasesView, productOptions, supplierDetail, supplierLedger, suppliersView } from "@/lib/offline/supplier-data";
import type { ApiDirectPurchase, ApiPurchaseOrder, ApiSupplier } from "@/lib/blink/types/suppliers";
import type { LocalProduct } from "@/lib/offline/types";
import type { LocalProductCost } from "@/lib/offline/stock-types";

const supplier = { id: "s1", name: "Acme", contact_name: null, email: null, phone: "0550", address: null, tax_id: null, balance: 70, category: null, payment_terms: null, delivery_schedule: null, communication_channel: null, status: "active", logo_url: null, contract_start_date: null, contract_end_date: null, monthly_supply_quota: null, quality_rating: null, notes: null, created_at: "2026-01-01T00:00:00Z", updated_at: "u" } as ApiSupplier;
const po = { id: "po1", supplier_id: "s1", order_date: "2026-12-01T00:00:00Z", expected_delivery_date: null, status: "partially_received", total_cost: 800, notes: null, items: [{ id: "i1", purchase_order_id: "po1", product_id: "p1", product_title: "Milk", quantity: 10, received_quantity: 4, cost_price: 80 }] } as ApiPurchaseOrder;
const milk: LocalProduct = { id: "p1", title: "Milk", image: "m.jpg", category: "", barcodes: ["111"], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" };

describe("supplier data", () => {
  it("lists suppliers by name, case-insensitively", () => {
    const rows = suppliersView([{ ...supplier, id: "b", name: "zeta" }, { ...supplier, id: "a", name: "Alpha" }, supplier]);
    expect(rows.map((s) => s.name)).toEqual(["Acme", "Alpha", "zeta"]);
    expect(rows[0].status).toBe("ACTIVE");
  });
  it("builds the detail with newest orders, payments and credits first and the balance", () => {
    const d = supplierDetail(supplier, [po, { ...po, id: "po2", order_date: "2026-12-05T00:00:00Z" }], [
      { id: "a", supplier_id: "s1", amount: 10, payment_date: "2026-12-01T00:00:00Z", notes: null },
      { id: "b", supplier_id: "s1", amount: 20, payment_date: "2026-12-03T00:00:00Z", notes: null },
    ], [
      { id: "c1", supplier_id: "s1", amount: 5, reason: "x", adjustment_date: "2026-12-02T00:00:00Z" },
      { id: "c2", supplier_id: "s1", amount: 6, reason: "y", adjustment_date: "2026-12-04T00:00:00Z" },
    ]);
    expect(d.purchaseOrders.map((p) => p.id)).toEqual(["po2", "po1"]);
    expect(d.payments.map((p) => p.id)).toEqual(["b", "a"]);
    expect(d.credits.map((p) => p.id)).toEqual(["c2", "c1"]);
    expect(d.balance).toBe(70);
  });
  it("lists only this supplier's rows in the detail", () => {
    const d = supplierDetail(supplier, [po, { ...po, id: "x", supplier_id: "other" }], [{ id: "z", supplier_id: "other", amount: 1, payment_date: "2026-12-01T00:00:00Z", notes: null }], []);
    expect(d.purchaseOrders.map((p) => p.id)).toEqual(["po1"]);
    expect(d.payments).toEqual([]);
  });
  it("ledger: what was received is a charge, payments lower it, newest first", () => {
    const l = supplierLedger(
      [po, { ...po, id: "pending", status: "pending", items: [{ ...po.items[0], id: "i9", received_quantity: 0 }] }],
      [{ id: "a", supplier_id: "s1", amount: 100.5, payment_date: "2026-12-03T00:00:00Z", notes: null }],
      [{ id: "c", supplier_id: "s1", amount: 5, reason: "fix", adjustment_date: "2026-12-04T00:00:00Z" }],
    );
    expect(l.map((e) => [e.kind, e.id, e.amount])).toEqual([["credit", "c", 5], ["payment", "a", -100.5], ["order", "po1", 320]]);
  });
  it("direct purchases newest first", () => {
    const mk = (id: string, at: string) => ({ id, vendor_name: null, notes: null, total_cost: 1, purchase_date: at, items: [] }) as ApiDirectPurchase;
    expect(directPurchasesView([mk("a", "2026-12-01T00:00:00Z"), mk("b", "2026-12-02T00:00:00Z")]).map((d) => d.id)).toEqual(["b", "a"]);
  });
  it("offers products with their cost only to those who hold costs", () => {
    const cost: LocalProductCost = { id: "p1", last_cost: 75, avg_cost: 82, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" };
    expect(productOptions([milk], [cost], [po], true)[0]).toMatchObject({ id: "p1", name: "Milk", barcode: "111", stock: 8, costPrice: 75, price: 110, unit: "each" });
    expect(productOptions([milk], [cost], [po], false)[0].costPrice).toBe(80);
    expect(productOptions([milk], [], [], false)[0].costPrice).toBeNull();
  });
  it("shows the till price when there is one", () => {
    expect(productOptions([{ ...milk, pos_price: 120 } as LocalProduct], [], [], false)[0].price).toBe(120);
  });
});

describe("suppliers overview", () => {
  const now = new Date(2026, 11, 6, 10);
  const at = (d: number, m = 11) => new Date(2026, m, d, 9).toISOString();
  it("totals what is owed, this month's orders and payments, and each supplier's last order", () => {
    const o = suppliersOverview(
      [{ balance: 250 }, { balance: 0 }, { balance: -40 }, { balance: 100.5 }],
      [
        { ...po, id: "a", supplier_id: "s1", order_date: at(2), total_cost: 800 },
        { ...po, id: "b", supplier_id: "s1", order_date: at(5), total_cost: 250 },
        { ...po, id: "c", supplier_id: "s2", order_date: at(20, 10), total_cost: 999 },
        { ...po, id: "d", supplier_id: "s2", order_date: at(4), total_cost: 70, status: "cancelled" },
      ],
      [
        { id: "p1", supplier_id: "s1", amount: 100, payment_date: at(3), notes: null },
        { id: "p2", supplier_id: "s1", amount: 60, payment_date: at(28, 10), notes: null },
      ],
      now
    );
    expect(o.totalOwed).toBe(350.5);
    expect(o.owedCount).toBe(2);
    expect(o.monthPurchases).toBe(1050);
    expect(o.monthPaid).toBe(100);
    expect(o.last.get("s1")).toEqual({ at: new Date(at(5)), total: 250 });
    expect(o.last.get("s2")?.total).toBe(999);
  });
  it("an order charges what was received; a cancelled one charges nothing", () => {
    const items = [{ costPrice: 80, receivedQuantity: 4 }, { costPrice: 10, receivedQuantity: 0 }] as never;
    expect(orderCharged({ status: "PARTIALLY_RECEIVED", items })).toBe(320);
    expect(orderCharged({ status: "CANCELLED", items })).toBe(0);
  });
  it("walks the balance back through a newest-first history", () => {
    expect(balancesAfter(150, [-100, 250])).toEqual([150, 250]);
    expect(balancesAfter(0, [])).toEqual([]);
  });
});
