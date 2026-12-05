import { z } from "zod";

import { roundMoney } from "@/lib/money";
import type { LocalProductCost, LocalProductFull, UndoPlan } from "@/lib/offline/stock-types";
import type {
  DirectPurchaseInput, LocalDirectPurchase, LocalSupplierPayment, LocalPurchaseOrder, LocalSupplier, PaymentChoice, PurchaseOrderInput, ReceiveLineInput, SupplierFailure,
} from "@/lib/offline/supplier-types";
import type { Built } from "@/lib/offline/supplier-payloads";

/*
 * Pure builders for the Stage 3B purchase operations (purchase orders, "received now", direct purchases): the
 * operation payload, the local effect and its undo, with the same rules as the SQL (a receipt charges
 * round2(cost x qty) per line; "received now" charges the whole order and a payment lowers it; stock and the
 * product's last cost follow). Mirror of blink-server `pos-sync-purchases.ts`. No database, clock or ids.
 *
 * The "received now" payment gets an id chosen here (`payment_id`, echoed by the server), so its row is on this PC at once and the pull brings the same row back.
 */

const toRecord = (o: object) => o as unknown as Record<string, unknown>;
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const lineTotal = (l: { quantity: number; cost_price: number }) => roundMoney(roundMoney(l.cost_price) * round3(l.quantity));
const sum = (lines: { quantity: number; cost_price: number }[]) => roundMoney(lines.reduce((t, l) => t + lineTotal(l), 0));
const fail = (code: SupplierFailure["code"], detail?: string): SupplierFailure => ({ success: false, code, ...(detail ? { detail } : {}) });
const nul = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

// ─── Payloads ───────────────────────────────────────────────────────────

export interface PoLinePayload {
  product_id: string;
  quantity: number;
  cost_price: number;
}
export interface PoCreatePayload {
  po_id: string;
  supplier_id: string;
  expected_delivery_date: string | null;
  notes: string | null;
  items: PoLinePayload[];
  receive_now?: true;
  /** The id of the "received now" payment row (only when something is paid now). */
  payment_id?: string;
  payment?: { mode: "full" | "partial" | "credit"; amount?: number };
}
export interface PoReceivePayload {
  po_id: string;
  lines: { product_id: string; received_now: number; expiry_date?: string }[];
}
export interface PoDeletePayload {
  po_id: string;
}
export interface DirectCreatePayload {
  purchase_id: string;
  vendor_name: string | null;
  notes: string | null;
  items: (PoLinePayload & { new_pos_price?: number; expiry_date?: string })[];
}
export interface DirectDeletePayload {
  purchase_id: string;
}

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().min(0).max(999_999_999);
const qty = z.number().positive().max(999_999_999);
const poLine = z.object({ product_id: uuid, quantity: qty, cost_price: money }).strict();
/** The server's strict shapes, so a writer (or a test) can check a payload before it is queued. */
export const poCreateSchema = z
  .object({
    po_id: uuid, supplier_id: uuid, expected_delivery_date: z.string().nullish(), notes: z.string().max(2000).nullish(),
    items: z.array(poLine).min(1).max(500), receive_now: z.boolean().optional(), payment_id: uuid.optional(),
    payment: z.object({ mode: z.enum(["full", "partial", "credit"]), amount: qty.optional() }).strict().optional(),
  })
  .strict()
  .refine((v) => !v.payment || v.receive_now);
export const poReceiveSchema = z
  .object({ po_id: uuid, lines: z.array(z.object({ product_id: uuid, received_now: qty, expiry_date: day.optional() }).strict()).min(1).max(500) })
  .strict();
export const poDeleteSchema = z.object({ po_id: uuid }).strict();
export const directCreateSchema = z
  .object({
    purchase_id: uuid, vendor_name: z.string().trim().max(200).nullish(), notes: z.string().max(2000).nullish(),
    items: z.array(poLine.extend({ new_pos_price: z.number().positive().optional(), expiry_date: day.optional() }).strict()).min(1).max(500),
  })
  .strict();
export const directDeleteSchema = z.object({ purchase_id: uuid }).strict();

// ─── Helpers ────────────────────────────────────────────────────────────

/** Takes the product's last cost to the line's cost (what the live functions do), only where a cost row is held and the cost is real. */
function costPatches(costs: LocalProductCost[], lines: { product_id: string; cost_price: number }[]) {
  const held = new Map(costs.map((c) => [c.id, c]));
  const effect: NonNullable<UndoPlan["patches"]> = [];
  const undo: NonNullable<UndoPlan["patches"]> = [];
  for (const l of lines) {
    const c = held.get(l.product_id);
    if (!c || !(l.cost_price > 0)) continue;
    effect.push({ table: "product_costs", id: l.product_id, fields: { last_cost: l.cost_price } });
    undo.push({ table: "product_costs", id: l.product_id, fields: { last_cost: c.last_cost } });
  }
  return { effect, undo: undo.reverse() };
}

function checkLines(lines: { quantity: number; costPrice: number }[]): SupplierFailure | null {
  if (!lines.length) return fail("empty_order");
  if (lines.some((l) => !Number.isFinite(l.quantity) || !(round3(l.quantity) > 0) || !Number.isFinite(l.costPrice) || l.costPrice < 0)) return fail("invalid_item");
  return null;
}

/** The payment of a "received now" order: what is paid now and what goes on the payload. */
function resolvePayment(choice: PaymentChoice | undefined, total: number): { paid: number; payload: NonNullable<PoCreatePayload["payment"]> } | null {
  if (!choice || choice.mode === "credit") return { paid: 0, payload: { mode: "credit" } };
  if (choice.mode === "full") return { paid: total, payload: { mode: "full" } };
  const amount = roundMoney(choice.amount ?? 0);
  if (!(amount > 0) || amount > total) return null;
  return { paid: amount, payload: { mode: "partial", amount } };
}

const delta = (table: string, id: string, d: number) => (d === 0 ? [] : [{ table, id, delta: d }]);

// ─── Purchase orders ────────────────────────────────────────────────────

/** Create an order; with `receiveNow` it also receives every line and records the payment, in one operation. */
export function buildPurchaseOrderCreate(i: {
  input: PurchaseOrderInput;
  id: string;
  supplier: LocalSupplier | undefined;
  products: LocalProductFull[];
  costs: LocalProductCost[];
  now: Date;
  /** Ids for the order's placeholder lines (the server's rows replace the order when the pull brings it back). */
  newId: () => string;
}): Built<PoCreatePayload> | SupplierFailure {
  const { input, supplier } = i;
  if (!supplier) return fail("supplier_not_found");
  const bad = checkLines(input.items);
  if (bad) return bad;
  const byId = new Map(i.products.map((p) => [p.id, p]));
  const missing = input.items.find((l) => !byId.has(l.productId));
  if (missing) return fail("product_not_found", missing.productId);

  const lines: PoLinePayload[] = input.items.map((l) => ({ product_id: l.productId, quantity: round3(l.quantity), cost_price: roundMoney(l.costPrice) }));
  const total = sum(lines);
  const pay = input.receiveNow ? resolvePayment(input.payment, total) : null;
  if (input.receiveNow && !pay) return fail("invalid_amount");

  const iso = i.now.toISOString();
  const paymentId = i.newId();
  const row: LocalPurchaseOrder = {
    id: i.id, supplier_id: supplier.id, order_date: iso, expected_delivery_date: input.expectedDeliveryDate ? new Date(input.expectedDeliveryDate).toISOString() : null,
    status: input.receiveNow ? "completed" : "pending", total_cost: total, notes: nul(input.notes),
    items: lines.map((l) => ({
      id: i.newId(), purchase_order_id: i.id, product_id: l.product_id, product_title: byId.get(l.product_id)!.title, quantity: l.quantity,
      received_quantity: input.receiveNow ? l.quantity : 0, cost_price: l.cost_price,
    })),
  };
  const payload: PoCreatePayload = {
    po_id: i.id, supplier_id: supplier.id, expected_delivery_date: row.expected_delivery_date, notes: row.notes, items: lines,
    ...(input.receiveNow && pay ? { receive_now: true as const, ...(pay.paid > 0 ? { payment_id: paymentId } : {}), payment: pay.payload } : {}),
  };
  const effect: UndoPlan = { puts: [{ table: "purchase_orders", row: toRecord(row) }] };
  const undo: UndoPlan = { deletes: [{ table: "purchase_orders", id: i.id }] };
  if (input.receiveNow && pay) {
    const net = roundMoney(total - pay.paid);
    const cp = costPatches(i.costs, lines);
    effect.stock = lines.map((l) => ({ productId: l.product_id, delta: l.quantity }));
    effect.balances = delta("suppliers", supplier.id, net);
    if (pay.paid > 0) {
      const payRow: LocalSupplierPayment = { id: paymentId, supplier_id: supplier.id, amount: pay.paid, payment_date: iso, notes: null };
      effect.puts = [...(effect.puts ?? []), { table: "supplier_payments", row: toRecord(payRow) }];
      undo.deletes = [...(undo.deletes ?? []), { table: "supplier_payments", id: paymentId }];
    }
    if (cp.effect.length) effect.patches = cp.effect;
    undo.stock = lines.map((l) => ({ productId: l.product_id, delta: -l.quantity }));
    undo.balances = delta("suppliers", supplier.id, -net);
    if (cp.undo.length) undo.patches = cp.undo;
  }
  return { success: true, id: i.id, payload, effect, undo };
}

/**
 * Book a delivery against an order (by line, as the receive dialog lists them). The payload names lines by
 * PRODUCT (an order made offline has item ids the server does not know). There is no per-line cost: the
 * server charges the order line's own cost, and so does this.
 */
export function buildPurchaseOrderReceive(i: {
  po: LocalPurchaseOrder | undefined;
  supplier: LocalSupplier | undefined;
  lines: ReceiveLineInput[];
  costs: LocalProductCost[];
}): Built<PoReceivePayload> | SupplierFailure {
  const { po } = i;
  if (!po) return fail("po_not_found");
  if (po.status === "cancelled") return fail("po_cancelled");
  const wanted = new Map<string, { qty: number; expiry?: string }>();
  for (const l of i.lines) {
    if (!(round3(l.receivedNow) > 0)) continue;
    const w = wanted.get(l.itemId) ?? { qty: 0 };
    wanted.set(l.itemId, { qty: round3(w.qty + l.receivedNow), expiry: l.expiryDate ?? w.expiry });
  }
  if (!wanted.size) return fail("nothing_to_receive");
  const known = new Set(po.items.map((it) => it.id));
  if ([...wanted.keys()].some((id) => !known.has(id))) return fail("item_not_found");

  // The payload names lines by PRODUCT, and the server (`pos_po_receive_offline`) spreads each line over that product's
  // order items, earliest first (created_at, id), each capped at what is still open on it. Do exactly the same here, so
  // the supplier balance and the line quantities on this till equal the server's, even with one product on several lines.
  const lines: PoReceivePayload["lines"] = [];
  for (const it of po.items) {
    const w = wanted.get(it.id);
    if (!w) continue;
    if (!it.product_id) return fail("item_not_found");
    lines.push({ product_id: it.product_id, received_now: w.qty, ...(w.expiry ? { expiry_date: w.expiry } : {}) });
  }
  const alloc = new Map<string, number>();
  for (const line of lines) {
    let need = round3(line.received_now);
    if (need <= 0) continue;
    let seen = false;
    let title = "";
    for (const it of po.items) {
      if (it.product_id !== line.product_id) continue;
      seen = true;
      title = it.product_title;
      const room = round3(it.quantity - it.received_quantity - (alloc.get(it.id) ?? 0));
      if (room <= 0) continue;
      const take = Math.min(need, room);
      alloc.set(it.id, round3((alloc.get(it.id) ?? 0) + take));
      need = round3(need - take);
      if (need <= 0) break;
    }
    if (!seen) return fail("item_not_found");
    if (need > 0) return fail("over_receive", title);
  }
  let charge = 0;
  const stockBy = new Map<string, number>();
  const costLines: { product_id: string; cost_price: number }[] = [];
  const items: LocalPurchaseOrder["items"] = [];
  for (const it of po.items) {
    const take = alloc.get(it.id);
    if (!take || !it.product_id) {
      items.push(it);
      continue;
    }
    charge += roundMoney(it.cost_price * take);
    stockBy.set(it.product_id, round3((stockBy.get(it.product_id) ?? 0) + take));
    costLines.push({ product_id: it.product_id, cost_price: Number(it.cost_price) });
    items.push({ ...it, received_quantity: round3(it.received_quantity + take) });
  }
  const stock = [...stockBy].map(([productId, delta]) => ({ productId, delta }));
  charge = roundMoney(charge);
  const status = items.every((x) => x.received_quantity >= x.quantity) ? "completed" : "partially_received";
  const cp = costPatches(i.costs, costLines);
  const sup = i.supplier;
  return {
    success: true,
    id: po.id,
    payload: { po_id: po.id, lines },
    effect: {
      puts: [{ table: "purchase_orders", row: toRecord({ ...po, items, status }) }],
      stock,
      balances: sup ? delta("suppliers", sup.id, charge) : [],
      ...(cp.effect.length ? { patches: cp.effect } : {}),
    },
    undo: {
      puts: [{ table: "purchase_orders", row: toRecord(po) }],
      stock: stock.map((s) => ({ productId: s.productId, delta: -s.delta })),
      balances: sup ? delta("suppliers", sup.id, -charge) : [],
      ...(cp.undo.length ? { patches: cp.undo } : {}),
    },
  };
}

/** Only an untouched pending order can be deleted (as online). */
export function buildPurchaseOrderDelete(i: { po: LocalPurchaseOrder | undefined }): Built<PoDeletePayload> | SupplierFailure {
  const { po } = i;
  if (!po) return fail("po_not_found");
  if (po.status !== "pending") return fail("po_not_pending");
  if (po.items.some((x) => x.received_quantity > 0)) return fail("po_has_received");
  return {
    success: true,
    id: po.id,
    payload: { po_id: po.id },
    effect: { deletes: [{ table: "purchase_orders", id: po.id }] },
    undo: { puts: [{ table: "purchase_orders", row: toRecord(po) }] },
  };
}

// ─── Direct purchases ───────────────────────────────────────────────────

/** Stock comes in at once; a line may also set the till price. */
export function buildDirectPurchaseCreate(i: {
  input: DirectPurchaseInput;
  id: string;
  products: LocalProductFull[];
  costs: LocalProductCost[];
  now: Date;
  newId: () => string;
}): Built<DirectCreatePayload> | SupplierFailure {
  const bad = checkLines(i.input.items);
  if (bad) return bad;
  const byId = new Map(i.products.map((p) => [p.id, p]));
  const missing = i.input.items.find((l) => !byId.has(l.productId));
  if (missing) return fail("product_not_found", missing.productId);

  const items: DirectCreatePayload["items"] = i.input.items.map((l) => ({
    product_id: l.productId, quantity: round3(l.quantity), cost_price: roundMoney(l.costPrice),
    ...(l.newPosPrice && l.newPosPrice > 0 ? { new_pos_price: roundMoney(l.newPosPrice) } : {}), ...(l.expiryDate ? { expiry_date: l.expiryDate } : {}),
  }));
  const total = sum(items);
  const row: LocalDirectPurchase = {
    id: i.id, vendor_name: nul(i.input.storeName), notes: nul(i.input.notes), total_cost: total, purchase_date: i.now.toISOString(),
    items: items.map((l) => ({ id: i.newId(), product_id: l.product_id, product_title: byId.get(l.product_id)!.title, quantity: l.quantity, cost_price: l.cost_price })),
  };
  const cp = costPatches(i.costs, items);
  const priced = items.filter((l) => l.new_pos_price);
  const pricePatches = priced.map((l) => ({ table: "products", id: l.product_id, fields: { price: l.new_pos_price, pos_price: l.new_pos_price } }));
  const priceUndo = priced
    .map((l) => ({ table: "products", id: l.product_id, fields: { price: byId.get(l.product_id)!.price, pos_price: byId.get(l.product_id)!.pos_price ?? null } }))
    .reverse();
  return {
    success: true,
    id: i.id,
    payload: { purchase_id: i.id, vendor_name: row.vendor_name, notes: row.notes, items },
    effect: {
      puts: [{ table: "direct_purchases", row: toRecord(row) }],
      stock: items.map((l) => ({ productId: l.product_id, delta: l.quantity })),
      patches: [...pricePatches, ...cp.effect],
    },
    undo: {
      deletes: [{ table: "direct_purchases", id: i.id }],
      stock: items.map((l) => ({ productId: l.product_id, delta: -l.quantity })),
      patches: [...priceUndo, ...cp.undo],
    },
  };
}

/** Undo a purchase: only while the stock it added is still there (the server checks the batches too and may still refuse). */
export function buildDirectPurchaseDelete(i: { purchase: LocalDirectPurchase | undefined; products: LocalProductFull[] }): Built<DirectDeletePayload> | SupplierFailure {
  const { purchase } = i;
  if (!purchase) return fail("purchase_not_found");
  const need = new Map<string, number>();
  for (const it of purchase.items) if (it.product_id) need.set(it.product_id, round3((need.get(it.product_id) ?? 0) + it.quantity));
  const byId = new Map(i.products.map((p) => [p.id, p]));
  for (const [productId, q] of need) {
    const p = byId.get(productId);
    if (p && p.stock < q) return fail("stock_too_low", p.title);
  }
  const present = [...need].filter(([productId]) => byId.has(productId));
  return {
    success: true,
    id: purchase.id,
    payload: { purchase_id: purchase.id },
    effect: { deletes: [{ table: "direct_purchases", id: purchase.id }], stock: present.map(([productId, q]) => ({ productId, delta: -q })) },
    undo: { puts: [{ table: "direct_purchases", row: toRecord(purchase) }], stock: present.map(([productId, q]) => ({ productId, delta: q })) },
  };
}
