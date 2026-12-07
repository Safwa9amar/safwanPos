import type { SaleHistoryItem, SaleReturnRecord } from "@/components/reports/sale-history-types";
import type { ApiSaleReturn } from "@/lib/blink/types/reports";

/** The codes `POST /pos/sales/{id}/returns` answers with (400 unless noted), plus the ones the till adds. */
export const SALE_RETURN_ERROR_CODES = ["over_return", "pack_line", "already_cancelled", "invalid_line", "not_found", "invalid_reason", "forbidden", "network", "failed"] as const;
export type SaleReturnErrorCode = (typeof SALE_RETURN_ERROR_CODES)[number];

/** A server code (or anything else) as one of the codes the dialog has a message for. */
export const toReturnErrorCode = (code: string | undefined): SaleReturnErrorCode =>
  (SALE_RETURN_ERROR_CODES as readonly string[]).includes(code ?? "") ? (code as SaleReturnErrorCode) : "failed";

/** A return as the history uses it. Tolerates missing optional fields (an older server). */
export function toSaleReturnRecord(r: ApiSaleReturn): SaleReturnRecord {
  return {
    id: r.id,
    createdAt: new Date(r.created_at),
    staffName: r.staff_name ?? null,
    reason: r.reason ?? null,
    note: r.note ?? null,
    restock: r.restock ?? true,
    lines: (r.lines ?? []).map((l) => ({ saleItemId: l.sale_item_id, productId: l.product_id ?? null, title: l.title, quantity: l.quantity, unitPrice: l.unit_price, amount: l.amount })),
    amount: r.amount ?? 0,
    refundCash: r.refund_cash ?? 0,
    refundCredit: r.refund_credit ?? 0,
  };
}

/** The return fields of one sale row: absent on a server without the migration, so everything defaults to "nothing returned". */
export function toReturnedFields(s: { returned_amount?: number | null; returns?: ApiSaleReturn[] | null }): { returnedAmount: number; returns: SaleReturnRecord[] } {
  return { returnedAmount: s.returned_amount ?? 0, returns: (s.returns ?? []).map(toSaleReturnRecord).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) };
}

/** What the till keeps of the server's answer to a return: the sale's totals and, per item id, the quantity returned so far. */
export interface SaleReturnPatch {
  returnedAmount: number;
  returns: SaleReturnRecord[];
  /** Server item id → quantity returned so far. */
  itemQty: Record<string, number>;
}

/** Puts a patch on a history row (by item id: the ids of a row from the server are the server's). Never lowers what the row already shows. */
export function applyReturnPatch<T extends { returnedAmount?: number; returns?: SaleReturnRecord[]; items: SaleHistoryItem[] }>(row: T, patch: SaleReturnPatch | undefined): T {
  if (!patch || patch.returnedAmount <= (row.returnedAmount ?? 0)) return row;
  return {
    ...row,
    returnedAmount: patch.returnedAmount,
    returns: patch.returns,
    items: row.items.map((i) => ({ ...i, returnedQuantity: Math.max(i.returnedQuantity ?? 0, patch.itemQty[i.id] ?? 0) })),
  };
}
