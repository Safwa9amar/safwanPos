import type { SaleHistoryRow } from "@/components/reports/sale-history-types";
import { toCompanyProfile } from "@/lib/blink/types/sales";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { toInvoiceSale, type InvoiceSale } from "@/lib/invoice/sale-source";
import type { PosLocalDb } from "@/lib/offline/db";
import { unpackSales, type SalesSnapshot } from "@/lib/offline/sales-history-local";

/** The shop header and settings (this PC's copy of the store row), as the print templates want them. */
export async function loadShopProfile(db: PosLocalDb): Promise<CompanyProfile | null> {
  const shop = await db.settings.get(db.storeId);
  return shop ? toCompanyProfile({ name: shop.name, logo: shop.logo, phone: shop.phone, pos_settings: shop.pos_settings }) : null;
}

/**
 * The sale behind an invoice, when this PC still has it: the till's own copy first (it has pack contents), then the saved sales
 * history windows. null = not here (an old sale the history copy does not cover): the invoice can then only be opened from the sales history.
 */
export async function findInvoiceSale(db: PosLocalDb, saleId: string): Promise<InvoiceSale | null> {
  const local = await db.sales.get(saleId);
  if (local) return toInvoiceSale(local);
  for (const snap of await db.snapshots.where("key").startsWith("reports.sales").toArray()) {
    const data = snap.data as SalesSnapshot | undefined;
    if (!data || !Array.isArray(data.rows)) continue;
    if (!data.rows.some((r) => r.id === saleId)) continue;
    const row = unpackSales({ ...data, rows: data.rows.filter((r) => r.id === saleId) })[0] as SaleHistoryRow | undefined;
    if (row) return toInvoiceSale(row);
  }
  return null;
}
