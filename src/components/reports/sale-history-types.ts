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
  taxId3Label?: string | null;
  taxId3Value?: string | null;
  taxId4Label?: string | null;
  taxId4Value?: string | null;
  invoicePrefix?: string | null;
  invoiceTitle: string | null;
  invoiceFooter: string | null;
  vatMode?: "none" | "included";
  vatRate?: number | null;
  stampMode?: "none" | "cash";
  stampRate?: number;
  stampMin?: number;
  stampMax?: number | null;
}

export interface SaleHistoryItem {
  id: string;
  productId: string | null;
  quantity: number;
  price: number;
  discount: number;
  product: { name: string; unit: string };
  /** Quantity already given back by earlier partial returns (absent on copies saved before returns existed). */
  returnedQuantity?: number;
  /** A pack line: packs cannot be partly returned (the whole sale can still be cancelled). */
  isPack?: boolean;
}

export type SaleReturnReason = "customer_return" | "wrong_items" | "damaged" | "other";

export interface SaleReturnLine {
  saleItemId: string;
  productId: string | null;
  title: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

/** One partial return of a sale (`pos_sale_returns`). */
export interface SaleReturnRecord {
  id: string;
  createdAt: Date;
  staffName: string | null;
  reason: SaleReturnReason | null;
  note: string | null;
  restock: boolean;
  lines: SaleReturnLine[];
  amount: number;
  refundCash: number;
  refundCredit: number;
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
  /** Value given back by partial returns (0 / absent: none). The stored total is NOT reduced: net = total - discount - returnedAmount. */
  returnedAmount?: number;
  /** The partial returns, newest first (detail / pull only; absent in lists and on older copies). */
  returns?: SaleReturnRecord[];
  items: SaleHistoryItem[];
  customer: { name: string; phone: string | null } | null;
  cashier: { name: string } | null;
  user: { name: string; companyProfile: SaleHistoryCompanyProfile };
}
