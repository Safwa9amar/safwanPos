/** Wire shapes of blink-server `/pos/reports/*` (snake_case). */

export type SaleCancelReason = "mistake" | "customer_return" | "wrong_items" | "duplicate" | "other";

export interface ApiSalesHistoryItem {
  id: string;
  product_id: string | null;
  pack_id?: string | null;
  pack_items?: { product_id: string | null; name: string; quantity: number; free_qty: number }[] | null;
  product_title: string;
  quantity: number;
  price: number;
  discount: number;
  unit_cost: number | null;
  unit: string | null;
}

export interface ApiSalesHistorySale {
  id: string;
  receipt_no: string;
  sale_date: string;
  total_amount: number;
  discount: number;
  payment_type: "cash" | "card" | "credit";
  amount_paid: number;
  due_date: string | null;
  customer_id: string | null;
  customer: { name: string; phone: string | null } | null;
  staff_id: string | null;
  cashier_name: string | null;
  /** Cancel / refund audit (all null while the sale stands). */
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: SaleCancelReason | null;
  cancel_note: string | null;
  refund_cash: number | null;
  refund_credit: number | null;
  items: ApiSalesHistoryItem[];
}

export interface ApiSalesHistory {
  sales: ApiSalesHistorySale[];
  store: { name: string; logo: string | null; phone: string | null };
  settings: Record<string, string>;
}

export interface ApiReport {
  id: string;
  title: string;
  content: string;
  created_at: string;
}
