import type { SaleCancelReason, SaleHistoryCompanyProfile, SaleHistoryRow } from "@/components/reports/sale-history-types";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import type { LocalSale } from "@/lib/offline/types";

/**
 * `/reports/history` offline: the saved server rows (dates as ISO strings, so they are JSON), the sales made on this till that the
 * server may not have yet, and their cancellations. Pure helpers, unit-tested.
 */

/** A `SaleHistoryRow` with every Date as an ISO string (what the snapshot stores). */
export type SaleHistoryJson = Omit<SaleHistoryRow, "saleDate" | "dueDate" | "cancellation" | "user"> & {
  /** `companyProfile` is left out when it equals the snapshot's `profile` (the shop header is the same on every row: stored once). */
  user: { name: string; companyProfile?: SaleHistoryCompanyProfile };
  saleDate: string;
  dueDate: string | null;
  cancellation: (Omit<NonNullable<SaleHistoryRow["cancellation"]>, "at"> & { at: string }) | null;
};

/** What `reports.sales.*` holds: the window it covers and its rows. */
export interface SalesSnapshot {
  from: string;
  to: string;
  /** The shop header every row's `user.companyProfile` repeats, stored ONCE (rows that differ keep their own). Older copies have none: their rows carry it. */
  profile?: SaleHistoryCompanyProfile | null;
  rows: SaleHistoryJson[];
}

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

const sameProfile = (a: SaleHistoryCompanyProfile | undefined | null, b: SaleHistoryCompanyProfile | undefined | null): boolean => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);

/** `profile` = the snapshot's shared shop header: a row whose own header is the same does not repeat it. */
export function rowToJson(r: SaleHistoryRow, profile?: SaleHistoryCompanyProfile | null): SaleHistoryJson {
  const user = sameProfile(r.user.companyProfile, profile) ? { name: r.user.name } : r.user;
  return { ...r, user, saleDate: iso(r.saleDate), dueDate: r.dueDate ? iso(r.dueDate) : null, cancellation: r.cancellation ? { ...r.cancellation, at: iso(r.cancellation.at) } : null };
}

/** `profile` = the snapshot's shared shop header, put back on rows that do not carry their own. */
export function rowFromJson(r: SaleHistoryJson, profile?: SaleHistoryCompanyProfile | null): SaleHistoryRow {
  const companyProfile = r.user.companyProfile ?? profile ?? shopProfile(null, r.user.name);
  return { ...r, user: { name: r.user.name, companyProfile }, saleDate: new Date(r.saleDate), dueDate: r.dueDate ? new Date(r.dueDate) : null, cancellation: r.cancellation ? { ...r.cancellation, at: new Date(r.cancellation.at) } : null };
}

/** The window a server answer covers, as the lean saved copy: the shop header once, rows without it. */
export function packSales(rows: SaleHistoryRow[], from: Date, to: Date): SalesSnapshot {
  const profile = rows[0]?.user.companyProfile ?? null;
  return { from: from.toISOString(), to: to.toISOString(), profile, rows: rows.map((r) => rowToJson(r, profile)) };
}

/** The rows of a saved copy as the page uses them (dates revived, shop header restored). */
export const unpackSales = (snap: SalesSnapshot): SaleHistoryRow[] => snap.rows.map((r) => rowFromJson(r, snap.profile));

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
  invoiceTitle: p?.invoiceTitle ?? null,
  invoiceFooter: p?.invoiceFooter ?? null,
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
    items: s.items.map((i) => ({ id: i.id, productId: i.productId, quantity: i.quantity, price: i.price, discount: i.discount, product: { name: i.product.name, unit: i.product.unit } })),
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
    return mine?.cancellation && !r.cancellation ? { ...r, cancellation: localSaleToRow(mine).cancellation } : r;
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
  return { from: w.from.toISOString(), to: w.to.toISOString(), profile: snap.profile, rows: snap.rows.filter((r) => inWindow(new Date(r.saleDate), w)) };
}
