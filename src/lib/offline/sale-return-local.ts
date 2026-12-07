import type { SaleReturnPatch } from "@/lib/blink/sale-returns";
import type { PosLocalDb } from "@/lib/offline/db";
import type { LocalSale } from "@/lib/offline/types";

/**
 * After the server accepted a return, the local copy of a sale made on this till shows it at once (badge, net total, returned
 * quantities). A till item id is `<sale>:<n>`, not the server's, so the lines are matched by position and product with the
 * rows the dialog worked on (which carry the server's ids). Pure; never lowers what the copy already shows.
 */
export function withReturnPatch(sale: LocalSale, rowItems: readonly { id: string; productId: string | null }[], patch: SaleReturnPatch): LocalSale {
  if (patch.returnedAmount <= (sale.returnedAmount ?? 0)) return sale;
  return {
    ...sale,
    returnedAmount: patch.returnedAmount,
    returns: patch.returns,
    items: sale.items.map((i, k) => {
      const row = rowItems[k];
      const qty = row && row.productId === i.productId ? (patch.itemQty[row.id] ?? 0) : 0;
      return { ...i, returnedQuantity: Math.max(i.returnedQuantity ?? 0, qty) };
    }),
  };
}

/** Saves the patched copy of the sale when this till has it (a sale only the server knows has no local copy: the page refetches). */
export async function patchLocalSaleReturn(db: PosLocalDb, saleId: string, rowItems: readonly { id: string; productId: string | null }[], patch: SaleReturnPatch): Promise<boolean> {
  const sale = await db.sales.get(saleId);
  if (!sale) return false;
  const next = withReturnPatch(sale, rowItems, patch);
  if (next !== sale) await db.sales.put(next);
  return true;
}
