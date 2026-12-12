// Blink POS Flexy + cards — GET/POST /pos/flexy/* (snake_case, as blink-server sends it).

export type FlexyStatus = "pending" | "sent" | "failed" | "rejected" | "expired" | "unknown" | "refunded";
export type FlexyKind = "topup" | "voucher";

export interface FlexyBalance {
  balance: number;
  held: number;
  /** balance - held: what a purchase can use. */
  available: number;
  frozen: boolean;
}

export interface FlexyMode {
  id: number;
  name: string;
  face_value: number;
  price: number;
}

export interface FlexyOperator {
  id: number;
  /** mobilis | djezzy | ooredoo — what POST /topups takes. */
  key: string;
  name: string;
  logo: string | null;
  first_number: string[];
  number_length: number[];
  modes: FlexyMode[];
}

export interface FlexyCard {
  id: number;
  name: string;
  image: string | null;
  face_value: number;
  price: number;
  out_of_stock: boolean;
}

export interface FlexyCategory {
  id: number;
  name: string;
  image: string | null;
  redeem_link: string | null;
  redeem_instructions: string | null;
  cards: FlexyCard[];
}

export interface FlexyCatalog {
  topup: { min: number; max: number; quick_amounts: number[]; commission_pct: number };
  operators: FlexyOperator[];
  voucher_categories: FlexyCategory[];
}

export interface FlexyOrder {
  id: string;
  kind: FlexyKind;
  status: FlexyStatus;
  provider_status: string | null;
  operator: string | null;
  mode: string | null;
  phone: string | null;
  voucher_id: string | null;
  voucher_name: string | null;
  voucher_category: string | null;
  quantity: number;
  face_value: number;
  price: number;
  commission_pct: number;
  profit: number;
  voucher_serial: string | null;
  /** Only on the purchase response. */
  voucher_key: string | null;
  voucher_key_masked: string | null;
  customer_name: string | null;
  error_code: string | null;
  error_message: string | null;
  refunded: boolean;
  created_at: string;
  updated_at: string;
  settled_at: string | null;
}

export interface FlexyOrdersPage {
  orders: FlexyOrder[];
  total: number;
  page: number;
  page_size: number;
  totals: { count: number; sold: number; cost: number; profit: number };
}

/** The error codes blink-server puts on a Flexy refusal. */
export type FlexyErrorCode =
  | "flexy_unavailable"
  | "service_unavailable"
  | "insufficient_balance"
  | "wallet_frozen"
  | "invalid_number"
  | "operator_mismatch"
  | "invalid_amount"
  | "not_found"
  | "out_of_stock"
  | "number_cooldown"
  | "rate_limited"
  | "mode_inactive"
  | "order_failed";

// ─── Flexy wallet (owner) — /pos/flexy/wallet/* ──────────────────────

export type WalletMethodId = "edahabia" | "cib" | "card";

export interface WalletTopupOptions {
  min: number;
  max: number;
  quick_amounts: number[];
  methods: { id: WalletMethodId; label: string; min_amount: number | null }[];
}

export interface WalletTopupQuote {
  /** What the wallet receives. */
  amount: number;
  fees: number;
  /** What the merchant pays (amount + fees). */
  total: number;
}

export interface WalletTopupStart extends WalletTopupQuote {
  payment_id: string;
  checkout_url: string;
}

export type WalletPaymentStatus = "pending" | "paid" | "failed" | "canceled" | "expired";

export interface WalletTopupStatus extends WalletTopupQuote {
  payment_id: string;
  status: WalletPaymentStatus;
  method: string;
  failure_reason: string | null;
  created_at: string;
  paid_at: string | null;
  balance: number;
}

export interface WalletEntry {
  id: string;
  /** topup_online | adjustment | flexy_purchase | flexy_refund | deposit | withdrawal | reversal | opening_balance … */
  kind: string;
  /** Signed: + credit, - debit. */
  amount: number;
  balance_after: number;
  /** adjustment: the staff's reason. */
  memo: string | null;
  created_at: string;
  order: { kind: string; operator: string | null; phone: string | null; voucher_name: string | null } | null;
  /** The online order behind an `order_earning` line (paid with Blink Cash, credited at delivery). Absent on an older server. */
  store_order?: { id: string; type: string; store_name: string | null; subtotal: number | null; status: string | null } | null;
  /** The cash request behind a `withdrawal` / `deposit` / `reversal` line. Absent on an older server. */
  transaction?: {
    id: string;
    type: string;
    status: string;
    method: string | null;
    amount: number;
    fees: number;
    total: number;
    completed_at: string | null;
    shop_name: string | null;
  } | null;
}

export interface WalletEntriesPage {
  items: WalletEntry[];
  total: number;
  page: number;
  limit: number;
  balance: number;
  /** Reserved by pending withdrawals; `available` = balance - held. Absent on an older server. */
  held?: number;
  available?: number;
  frozen?: boolean;
}
