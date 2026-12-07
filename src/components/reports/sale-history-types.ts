/**
 * One row of the sales history, as `getSalesHistory` returns it (mapped from
 * blink-server `GET /pos/reports/sales`).
 *
 * It keeps the camelCase shape of the old Prisma row so the same `<Receipt>` the POS prints can
 * reprint a past sale: `user.name` / `user.companyProfile` carry the store header + invoice
 * settings (the store's name, logo, phone and `stores.pos_settings`), `cashier` the staff member
 * who rang it up (null = the owner). `paymentType` stays upper-case (`CASH | CARD | CREDIT`).
 */
export interface SaleHistoryCompanyProfile {
  name: string | null;
  logoUrl: string | null;
  phone: string | null;
  address: string | null;
  email: string | null;
  website: string | null;
  taxId1Label: string | null;
  taxId1Value: string | null;
  taxId2Label: string | null;
  taxId2Value: string | null;
  invoiceTitle: string | null;
  invoiceFooter: string | null;
  vatMode?: "none" | "included";
  vatRate?: number | null;
}

export interface SaleHistoryItem {
  id: string;
  productId: string | null;
  quantity: number;
  price: number;
  discount: number;
  product: { name: string; unit: string };
}

export type SaleCancelReason = "mistake" | "customer_return" | "wrong_items" | "duplicate" | "other";

/** Who cancelled a sale, when, why, and the money that went back. */
export interface SaleCancellation {
  at: Date;
  byName: string | null;
  reason: SaleCancelReason | null;
  note: string | null;
  /** Cash handed back to the customer. */
  refundCash: number;
  /** Debt removed from the customer's balance. */
  refundCredit: number;
}

export interface SaleHistoryRow {
  id: string;
  /** Short reference printed on the receipt (unique per store). */
  receiptNo: string;
  saleDate: Date;
  totalAmount: number;
  discount: number;
  paymentType: "CASH" | "CARD" | "CREDIT";
  amountPaid: number;
  dueDate: Date | null;
  customerId: string | null;
  /** Set once the sale is cancelled / refunded (the row stays, flagged). */
  cancellation: SaleCancellation | null;
  items: SaleHistoryItem[];
  customer: { name: string; phone: string | null } | null;
  cashier: { name: string } | null;
  user: { name: string; companyProfile: SaleHistoryCompanyProfile };
}
