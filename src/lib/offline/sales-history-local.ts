import type { SaleCancelReason, SaleHistoryCompanyProfile, SaleHistoryItem, SaleHistoryRow, SaleReturnRecord } from "@/components/reports/sale-history-types";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import type { LocalSale } from "@/lib/offline/types";

/**
 * `/reports/history` offline: the saved server rows (dates as ISO strings, so they are JSON), the sales made on this till that the
 * server may not have yet, and their cancellations. Pure helpers, unit-tested.
 */

/** A `SaleHistoryRow` with every Date as an ISO string (what the snapshot stores). Lean rows leave out what is empty or shared (see `packSales`). */
export type SaleHistoryJson = Omit<SaleHistoryRow, "saleDate" | "dueDate" | "cancellation" | "user" | "items" | "customerId" | "customer" | "returns"> & {
  /** `companyProfile` is left out when it equals the snapshot's `profile` (the shop header is the same on every row: stored once). */
  user: { name: string; companyProfile?: SaleHistoryCompanyProfile };
  saleDate: string;
  /** Empty fields are left out of a lean row and read back as null. */
  dueDate?: string | null;
  customerId?: string | null;
  customer?: SaleHistoryRow["customer"];
  cancellation?: (Omit<NonNullable<SaleHistoryRow["cancellation"]>, "at"> & { at: string }) | null;
  /** Partial returns (dates as strings); left out of a lean row when there are none. */
  returns?: (Omit<SaleReturnRecord, "createdAt"> & { createdAt: string })[];
  /** In a lean row an item has no `id` (only a React key; it is rebuilt) and no `product` when the snapshot's `products` table has it. */
  items: (Omit<SaleHistoryItem, "id" | "product" | "discount"> & { id?: string; discount?: number; product?: SaleHistoryItem["product"] })[];
};

/** What `reports.sales.*` holds: the window it covers and its rows. */
export interface SalesSnapshot {
  from: string;
  to: string;
  /** The shop header every row's `user.companyProfile` repeats, stored ONCE (rows that differ keep their own). Older copies have none: their rows carry it. */
  profile?: SaleHistoryCompanyProfile | null;
  /** Name and unit of each product sold, stored once (an item names its `productId`). Older copies have none: their items carry it. */
  products?: Record<string, SaleHistoryItem["product"]>;
  /** The copy is too big for the 2 MB guard, so only the newest sales are kept: `from` is the first day it covers. */
  truncated?: boolean;
  rows: SaleHistoryJson[];
}

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

const sameProfile = (a: SaleHistoryCompanyProfile | undefined | null, b: SaleHistoryCompanyProfile | undefined | null): boolean => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const sameProduct = (a: SaleHistoryItem["product"] | undefined, b: SaleHistoryItem["product"] | undefined): boolean => !!a && !!b && a.name === b.name && a.unit === b.unit;

type Shared = { profile?: SaleHistoryCompanyProfile | null; products?: SalesSnapshot["products"] };

/**
 * A row as JSON. With no `shared` it is the full row (dates as strings). With `shared` (what `packSales` passes) the lean form is used: the shop header
 * and product names that equal the shared ones are left out, an item's id is dropped, and null / zero fields are omitted.
 */
export function rowToJson(r: SaleHistoryRow, shared?: Shared): SaleHistoryJson {
  const returns = r.returns?.length ? r.returns.map((x) => ({ ...x, createdAt: iso(x.createdAt) })) : undefined;
  const base = { ...r, returns, saleDate: iso(r.saleDate), dueDate: r.dueDate ? iso(r.dueDate) : null, cancellation: r.cancellation ? { ...r.cancellation, at: iso(r.cancellation.at) } : null };
  if (!shared) return base;
  const { dueDate, customerId, customer, cancellation, items, returns: _returns, returnedAmount, ...rest } = base;
  void _returns;
  return {
    ...rest,
    ...(returnedAmount ? { returnedAmount } : {}),
    ...(returns ? { returns } : {}),
    user: sameProfile(r.user.companyProfile, shared.profile) ? { name: r.user.name } : r.user,
    ...(dueDate ? { dueDate } : {}),
    ...(customerId ? { customerId } : {}),
    ...(customer ? { customer } : {}),
    ...(cancellation ? { cancellation } : {}),
    items: items.map((i) => {
      const { id, product, discount, returnedQuantity, ...item } = i;
      void id;
      return { ...item, ...(discount ? { discount } : {}), ...(returnedQuantity ? { returnedQuantity } : {}), ...(i.productId && sameProduct(shared.products?.[i.productId], product) ? {} : { product }) };
    }),
  };
}

/** The saved row as the page uses it (dates revived, the shared shop header and product names put back, null fields restored). */
export function rowFromJson(r: SaleHistoryJson, shared?: Shared): SaleHistoryRow {
  const { returns, ...rest } = r;
  const companyProfile = r.user.companyProfile ?? shared?.profile ?? shopProfile(null, r.user.name);
  return {
    ...rest,
    customerId: r.customerId ?? null,
    customer: r.customer ?? null,
    user: { name: r.user.name, companyProfile },
    saleDate: new Date(r.saleDate),
    dueDate: r.dueDate ? new Date(r.dueDate) : null,
    cancellation: r.cancellation ? { ...r.cancellation, at: new Date(r.cancellation.at) } : null,
    // Only when the copy has them: a copy saved before returns existed reads back unchanged.
    ...(returns ? { returns: returns.map((x) => ({ ...x, createdAt: new Date(x.createdAt) })) } : {}),
    items: r.items.map((i, k) => ({ ...i, id: i.id ?? `${r.id}#${k}`, discount: i.discount ?? 0, ...(i.returnedQuantity ? { returnedQuantity: i.returnedQuantity } : {}), product: i.product ?? (i.productId ? shared?.products?.[i.productId] : undefined) ?? { name: "", unit: "each" } })),
  };
}

/** Largest a packed window may be before its oldest sales are dropped (the guard is `SNAPSHOT_MAX_BYTES` = 2 MB; some room is left for the sales made meanwhile). */
export const SALES_SNAPSHOT_BUDGET_BYTES = 1_800_000;
const sizeOfJson = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

/** The window a server answer covers, as the lean copy: the shop header and each product's name stored once, rows without what is empty. */
export function packSales(rows: SaleHistoryRow[], from: Date, to: Date): SalesSnapshot {
  const profile = rows[0]?.user.companyProfile ?? null;
  const products: Record<string, SaleHistoryItem["product"]> = {};
  for (const r of rows) for (const i of r.items) if (i.productId && !products[i.productId]) products[i.productId] = i.product;
  return { from: from.toISOString(), to: to.toISOString(), profile, products, rows: rows.map((r) => rowToJson(r, { profile, products })) };
}

/**
 * What is SAVED of a packed window: itself when it fits `budget` bytes, otherwise only its newest whole days (`truncated`, `from` = the first day kept),
 * so a busy shop still has its recent sales offline instead of nothing. The page keeps showing the full answer while online.
 */
export function trimSales(snap: SalesSnapshot, budget = SALES_SNAPSHOT_BUDGET_BYTES): SalesSnapshot {
  if (sizeOfJson(snap) <= budget) return snap;
  const sorted = [...snap.rows].sort((a, b) => (a.saleDate < b.saleDate ? 1 : -1));
  let used = sizeOfJson({ ...snap, rows: [] });
  let count = 0;
  for (const r of sorted) {
    used += sizeOfJson(r) + 1;
    if (used > budget) break;
    count++;
  }
  const kept = sorted.slice(0, Math.max(1, count));
  const oldest = new Date(kept[kept.length - 1].saleDate);
  const dayStart = new Date(oldest.getFullYear(), oldest.getMonth(), oldest.getDate());
  // The oldest kept day may be only partly kept: start the copy the day after.
  const firstDay = count < sorted.length ? new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1) : dayStart;
  const from = new Date(snap.from);
  const day = firstDay > from ? firstDay : from;
  return { ...snap, from: day.toISOString(), truncated: true, rows: kept.filter((r) => new Date(r.saleDate).getTime() >= day.getTime()) };
}

/** The rows of a saved copy as the page uses them. */
export const unpackSales = (snap: SalesSnapshot): SaleHistoryRow[] => snap.rows.map((r) => rowFromJson(r, snap));

const shopProfile = (p: CompanyProfile | null | undefined, name: string | null) => ({
  name: p?.name ?? name,
  logoUrl: p?.logoUrl ?? null,
  phone: p?.phone ?? null,
  address: p?.address ?? null,
  email: p?.email ?? null,
  website: p?.website ?? null,
  taxId1Label: p?.taxId1Label ?? null,
  taxId1Value: p?.taxId1Value ?? null,
  taxId2Label: p?.taxId2Label ?? null,
  taxId2Value: p?.taxId2Value ?? null,
  taxId3Label: p?.taxId3Label ?? null,
  taxId3Value: p?.taxId3Value ?? null,
  taxId4Label: p?.taxId4Label ?? null,
  taxId4Value: p?.taxId4Value ?? null,
  invoicePrefix: p?.invoicePrefix ?? null,
  invoiceTitle: p?.invoiceTitle ?? null,
  invoiceFooter: p?.invoiceFooter ?? null,
  vatMode: p?.vatMode ?? "none",
  vatRate: p?.vatRate ?? null,
  stampMode: p?.stampMode ?? "none",
  stampRate: p?.stampRate,
  stampMin: p?.stampMin,
  stampMax: p?.stampMax,
});

/** A sale of this till as a history row (items without their cost; the cancellation as the till recorded it). */
export function localSaleToRow(s: LocalSale): SaleHistoryRow {
  return {
    id: s.id,
    receiptNo: s.receiptNo,
    saleDate: new Date(s.saleDate),
    totalAmount: s.totalAmount,
    discount: s.discount,
    paymentType: s.paymentType,
    amountPaid: s.amountPaid,
    dueDate: s.dueDate ? new Date(s.dueDate) : null,
    customerId: s.customerId,
    cancellation: s.cancellation
      ? { at: new Date(s.cancellation.at), byName: s.cancellation.byName, reason: s.cancellation.reason as SaleCancelReason, note: s.cancellation.note, refundCash: s.amountPaid, refundCredit: s.cancellation.balanceReduced ?? s.debt }
      : null,
    returnedAmount: s.returnedAmount ?? 0,
    returns: s.returns ?? [],
    items: s.items.map((i) => ({ id: i.id, productId: i.productId, quantity: i.quantity, price: i.price, discount: i.discount, product: { name: i.product.name, unit: i.product.unit }, returnedQuantity: i.returnedQuantity ?? 0, isPack: !!i.packId || !!i.packItems?.length })),
    customer: s.customer ? { name: s.customer.name ?? "", phone: s.customer.phone } : null,
    cashier: s.cashier?.name ? { name: s.cashier.name } : null,
    user: { name: s.user.name ?? "", companyProfile: shopProfile(s.user.companyProfile, s.user.name) },
  };
}

export interface MergeWindow {
  from: Date;
  to: Date;
}

const startOfDayMs = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const endOfDayMs = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;

export const inWindow = (saleDate: Date, w: MergeWindow): boolean => saleDate.getTime() >= startOfDayMs(w.from) && saleDate.getTime() <= endOfDayMs(w.to);

/**
 * The rows to show: the saved server rows, plus the sales of this till inside the window that are not among them (matched by id or
 * receipt number), newest first. A sale of this till that was cancelled here shows as cancelled even before the server confirms.
 * Returns the ids of the rows that come from this PC only (`pending`).
 */
export function mergeSalesRows(server: SaleHistoryRow[], local: LocalSale[], window: MergeWindow): { rows: SaleHistoryRow[]; pending: Set<string> } {
  const localById = new Map(local.map((s) => [s.id, s]));
  const known = new Set<string>();
  const rows = server.map((r) => {
    known.add(r.id);
    known.add(`#${r.receiptNo}`);
    const mine = localById.get(r.id);
    if (!mine) return r;
    let row = mine.cancellation && !r.cancellation ? { ...r, cancellation: localSaleToRow(mine).cancellation } : r;
    // A return made here, newer than the saved copy, shows at once.
    if ((mine.returnedAmount ?? 0) > (row.returnedAmount ?? 0)) {
      const m = localSaleToRow(mine);
      // A till item id is `<sale>:<n>`, not the server's: lines are matched by position (and product).
      row = { ...row, returnedAmount: m.returnedAmount, returns: m.returns,
        items: row.items.map((i, k) => ({ ...i, returnedQuantity: Math.max(i.returnedQuantity ?? 0, m.items[k]?.productId === i.productId ? (m.items[k]?.returnedQuantity ?? 0) : 0) })) };
    }
    return row;
  });
  const pending = new Set<string>();
  for (const s of local) {
    if (known.has(s.id) || known.has(`#${s.receiptNo}`) || s.refused) continue;
    const row = localSaleToRow(s);
    if (!inWindow(row.saleDate, window)) continue;
    rows.push(row);
    pending.add(row.id);
  }
  rows.sort((a, b) => b.saleDate.getTime() - a.saleDate.getTime());
  return { rows, pending };
}

/** Rows of a saved window that fall inside a smaller one: lets a range never saved on its own be answered from a wider saved copy. */
export function sliceSalesSnapshot(snap: SalesSnapshot, w: MergeWindow): SalesSnapshot | null {
  const covers = startOfDayMs(new Date(snap.from)) <= startOfDayMs(w.from) && endOfDayMs(new Date(snap.to)) >= endOfDayMs(w.to);
  if (!covers) return null;
  return { from: w.from.toISOString(), to: w.to.toISOString(), profile: snap.profile, products: snap.products, ...(snap.truncated ? { truncated: true } : {}), rows: snap.rows.filter((r) => inWindow(new Date(r.saleDate), w)) };
}
