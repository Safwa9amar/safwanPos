import type { Customer } from "@/lib/blink/types/customers";
import type { Sale } from "@/lib/blink/types/sales";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { calculateCartTotals, clampDiscount, resolveAmountPaid, type PaymentType } from "@/lib/cart-math";
import type { LocalPack } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";
import type { CartItem } from "@/types";

/** "<till code>-<counter>", e.g. 2-000481. Printed on the receipt and never changed afterwards. */
export const formatReceiptNo = (tillCode: number, counter: number) => `${tillCode}-${String(counter).padStart(6, "0")}`;

type WireLine =
  | { product_id: string; quantity: number; price: number; title: string; manual?: "discount" | "override"; list_price?: number }
  | { pack_id: string; quantity: number; price: number; name: string; items: { product_id: string; name: string; quantity: number; free_qty: number }[] };

/** The `sale.create` operation payload (server: src/lib/pos-sync-sales.ts). */
export interface SaleCreatePayload {
  sale_id: string;
  receipt_no: string;
  items: WireLine[];
  payment_type: "cash" | "card" | "credit";
  customer_id?: string | null;
  amount_paid?: number;
  discount?: number;
  due_date?: string;
}

export interface BuildSaleInput {
  saleId: string;
  receiptNo: string;
  now: Date;
  storeId: string;
  items: CartItem[];
  /** The till's packs by id (pack contents are sent with the sale). */
  packs: ReadonlyMap<string, LocalPack>;
  paymentType: PaymentType;
  customer: Customer | null;
  /** Credit: the deposit. Cash/card: ignored (settled in full). */
  amountPaid?: number;
  discount?: number;
  /** YYYY-MM-DD, credit sales with an unpaid part. */
  dueDate?: string;
  cashier: { id: string | null; name: string | null };
  shop: { name: string | null; companyProfile: CompanyProfile | null };
}

export interface BuiltSale {
  payload: SaleCreatePayload;
  /** What the receipt and the local history show. */
  sale: Sale;
  debt: number;
  /** Units leaving the shelf, per product (packs opened into their contents). */
  stockChanges: { productId: string; delta: number }[];
  soldPastZero: { title: string; stockAfter: number }[];
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The server's payload bounds (blink-server src/lib/pos-sync-sales.ts): a sale beyond them would print and then be refused. */
export const SALE_LIMITS = { minQuantity: 0.001, maxQuantity: 999_999, maxPrice: 99_999_999, maxLines: 500, maxTotal: 9_999_999_999, maxTitle: 300 } as const;

/** Throws `invalid_quantity`, `invalid_price`, `too_many_lines` or `total_too_large`; returns the lines as they will be sent and printed. */
function normaliseItems(items: CartItem[]): CartItem[] {
  if (items.length > SALE_LIMITS.maxLines) throw new Error("too_many_lines");
  let total = 0;
  const out = items.map((item) => {
    const quantity = round3(item.quantity);
    const price = round2(item.price);
    if (!Number.isFinite(quantity) || quantity < SALE_LIMITS.minQuantity || quantity > SALE_LIMITS.maxQuantity) throw new Error("invalid_quantity");
    if (item.packId && !Number.isInteger(quantity)) throw new Error("invalid_quantity");
    if (!Number.isFinite(price) || price < 0 || price > SALE_LIMITS.maxPrice) throw new Error("invalid_price");
    total += price * quantity;
    return { ...item, quantity, price, name: item.name.slice(0, SALE_LIMITS.maxTitle) };
  });
  if (total > SALE_LIMITS.maxTotal) throw new Error("total_too_large");
  return out;
}

/**
 * Everything about a sale that can be decided on the till, with the same arithmetic as the server
 * (`cart-math.ts` mirrors `pos-sales.ts`). Throws `empty_cart`, `customer_required`, `pack_unavailable`, `invalid_quantity`, `invalid_price`, `too_many_lines` or `total_too_large`.
 */
export function buildSale(input: BuildSaleInput): BuiltSale {
  if (input.items.length === 0) throw new Error("empty_cart");
  if (input.paymentType === "CREDIT" && !input.customer) throw new Error("customer_required");

  const cart = normaliseItems(input.items);
  const totals = calculateCartTotals(cart);
  const discount = clampDiscount(input.discount ?? 0, totals.totalAmount);
  const final = roundMoney(totals.totalAmount - discount);
  const payment = resolveAmountPaid(input.paymentType, input.amountPaid, final);

  const leaving = new Map<string, number>();
  const take = (productId: string, qty: number) => leaving.set(productId, round3((leaving.get(productId) ?? 0) + qty));
  const soldPastZero: BuiltSale["soldPastZero"] = [];
  const pastZeroAt = new Map<string, number>();

  const lines: WireLine[] = cart.map((item) => {
    if (item.packId) {
      const pack = input.packs.get(item.packId);
      if (!pack) throw new Error("pack_unavailable");
      for (const c of pack.items) take(c.product_id, (c.quantity + c.free_qty) * item.quantity);
      return {
        pack_id: item.packId,
        quantity: item.quantity,
        price: item.price,
        name: item.name,
        items: pack.items.map((c) => ({ product_id: c.product_id, name: c.name, quantity: c.quantity, free_qty: c.free_qty })),
      };
    }
    take(item.productId, item.quantity);
    // A product can sit on two lines (loose units and a carton): what is left counts everything this sale takes of it, once.
    const after = round3(item.stock - (leaving.get(item.productId) ?? item.quantity));
    if (after < 0) {
      const seen = pastZeroAt.get(item.productId);
      if (seen !== undefined) soldPastZero[seen] = { title: item.name, stockAfter: after };
      else pastZeroAt.set(item.productId, soldPastZero.push({ title: item.name, stockAfter: after }) - 1);
    }
    // Only a line whose price was changed on purpose says so (the server then raises no price_differs for it).
    const changed = item.manual !== undefined && item.listPrice !== undefined && round2(item.listPrice) !== item.price;
    return { product_id: item.productId, quantity: item.quantity, price: item.price, title: item.name, ...(changed ? { manual: item.manual, list_price: round2(item.listPrice as number) } : {}) };
  });

  const credit = input.paymentType === "CREDIT";
  const dueDate = credit && payment.debt > 0 && input.dueDate ? input.dueDate : undefined;

  const sale: Sale = {
    id: input.saleId,
    receiptNo: input.receiptNo,
    userId: input.storeId,
    cashierId: input.cashier.id,
    totalAmount: totals.totalAmount,
    discount,
    paymentType: input.paymentType,
    saleDate: input.now,
    customerId: credit ? (input.customer?.id ?? null) : null,
    amountPaid: payment.amountPaid,
    dueDate: dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null,
    items: cart.map((item, i) => ({
      id: `${input.saleId}:${i}`,
      saleId: input.saleId,
      productId: item.packId ? null : item.productId,
      quantity: item.quantity,
      price: item.price,
      discount: 0,
      unitCost: null,
      product: { name: item.name, unit: item.packId ? "PACK" : item.unit },
      packId: item.packId ?? null,
      packItems: item.packItems ?? null,
      ...(!item.packId && item.manual && item.listPrice !== undefined && round2(item.listPrice) !== item.price ? { listPrice: round2(item.listPrice) } : {}),
    })),
    user: { name: input.shop.name, companyProfile: input.shop.companyProfile },
    customer: credit && input.customer ? { name: input.customer.name, phone: input.customer.phone } : null,
    cashier: input.cashier.name ? { name: input.cashier.name } : null,
  };

  return {
    payload: {
      sale_id: input.saleId,
      receipt_no: input.receiptNo,
      items: lines,
      payment_type: input.paymentType.toLowerCase() as SaleCreatePayload["payment_type"],
      ...(credit ? { customer_id: input.customer?.id ?? null, amount_paid: payment.amountPaid } : {}),
      ...(discount > 0 ? { discount } : {}),
      ...(dueDate ? { due_date: dueDate } : {}),
    },
    sale,
    debt: payment.debt,
    stockChanges: [...leaving.entries()].map(([productId, qty]) => ({ productId, delta: -qty })),
    soldPastZero,
  };
}
