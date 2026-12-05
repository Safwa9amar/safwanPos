import {
  toCredit, toDirectPurchase, toPayment, toPurchaseOrder, toSupplier,
  type ApiCredit, type ApiDirectPurchase, type ApiPayment, type ApiPurchaseOrder, type ApiSupplier,
  type DirectPurchase, type ProductOption, type Supplier, type SupplierWithDetails,
} from "@/lib/blink/types/suppliers";
import { roundMoney } from "@/lib/money";
import type { LocalProductCost } from "@/lib/offline/stock-types";
import type { LocalProduct } from "@/lib/offline/types";

/** The suppliers list (`GET /pos/suppliers`) from this PC, by name. */
export const suppliersView = (rows: ApiSupplier[]): Supplier[] => rows.map(toSupplier).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

/** The direct purchases list, newest first. */
export const directPurchasesView = (rows: ApiDirectPurchase[]): DirectPurchase[] => rows.map(toDirectPurchase).sort((a, b) => b.purchaseDate.getTime() - a.purchaseDate.getTime());

/** `GET /pos/suppliers/{id}`, from this PC: the supplier with its own orders, payments and credits, newest first. */
export function supplierDetail(s: ApiSupplier, orders: ApiPurchaseOrder[], payments: ApiPayment[], credits: ApiCredit[]): SupplierWithDetails {
  return {
    ...toSupplier(s),
    purchaseOrders: orders.filter((o) => o.supplier_id === s.id).map(toPurchaseOrder).sort((a, b) => b.orderDate.getTime() - a.orderDate.getTime()),
    payments: payments.filter((p) => p.supplier_id === s.id).map(toPayment).sort((a, b) => b.paymentDate.getTime() - a.paymentDate.getTime()),
    credits: credits.filter((c) => c.supplier_id === s.id).map(toCredit).sort((a, b) => b.adjustmentDate.getTime() - a.adjustmentDate.getTime()),
  };
}

export interface LedgerEntry {
  kind: "order" | "payment" | "credit";
  id: string;
  at: string;
  /** What this entry did to the balance: charges and credits positive, payments negative. */
  amount: number;
}

/**
 * What moved a supplier's balance, newest first: what an order has received so far (cost × received), each
 * payment (negative) and each credit adjustment. Orders with nothing received yet charge nothing.
 */
export function supplierLedger(orders: ApiPurchaseOrder[], payments: ApiPayment[], credits: ApiCredit[]): LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    const charged = roundMoney(o.items.reduce((t, i) => t + roundMoney(Number(i.cost_price) * Number(i.received_quantity)), 0));
    if (charged > 0) entries.push({ kind: "order", id: o.id, at: o.order_date, amount: charged });
  }
  for (const p of payments) entries.push({ kind: "payment", id: p.id, at: p.payment_date, amount: -roundMoney(Number(p.amount)) });
  for (const c of credits) entries.push({ kind: "credit", id: c.id, at: c.adjustment_date, amount: roundMoney(Number(c.amount)) });
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

/** The product picker of the purchase screens. Cost: the cost row (owner / manager), else the last cost in the order history. */
export function productOptions(products: (LocalProduct & { pos_price?: number | null })[], costs: LocalProductCost[], orders: ApiPurchaseOrder[], showCost: boolean): ProductOption[] {
  const byCost = new Map(costs.map((c) => [c.id, c.last_cost]));
  const lastFromOrders = new Map<string, { at: string; cost: number }>();
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    for (const i of o.items) {
      if (!i.product_id) continue;
      const seen = lastFromOrders.get(i.product_id);
      if (!seen || o.order_date > seen.at) lastFromOrders.set(i.product_id, { at: o.order_date, cost: Number(i.cost_price) });
    }
  }
  return products
    .map((p) => ({
      id: p.id, name: p.title, barcode: p.barcodes[0] ?? "", stock: p.stock,
      costPrice: (showCost ? byCost.get(p.id) : null) ?? lastFromOrders.get(p.id)?.cost ?? null,
      price: p.pos_price ?? p.price, unit: p.sale_unit, image: p.image,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
