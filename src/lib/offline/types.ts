import type { StockBatch, StockMovement } from "@/lib/blink/types/inventory";
import type { ApiSellablePack, Sale } from "@/lib/blink/types/sales";
import type { Access } from "@/lib/offline/roles";
import type { ApiLabel } from "@/lib/offline/snapshot-types";

/** Offline sync — shapes shared by the local DB, the engine and the `/sync-api` bridge (snake_case = wire). */

export type OpStatus = "pending" | "applied" | "review" | "rejected";

/** One queued operation. `seq` is this till's own order; the server applies in that order. */
export interface OutboxOp {
  opId: string;
  seq: number;
  kind: string;
  payload: unknown;
  /** ISO, the till's clock when it happened. */
  occurredAt: string;
  status: OpStatus;
  /** Times the server answered "retry" for it. */
  attempts: number;
  error: string | null;
  code: string | null;
  result: unknown;
  syncedAt: string | null;
  /** Who was unlocked on the till when it happened (null = the owner). */
  staffId: string | null;
  /** The waiting operations that must be accepted first (they create an id this one uses). Sent with the op. */
  needs?: string[];
  /** How to take the local effect back if the server refuses the operation (catalog kinds; see effects.ts). */
  undo?: UndoPlan | null;
  /** `api.call` only: the sentence the sync centre shows ("Repair ticket for Ahmed: status changed to Ready"). */
  label?: ApiLabel;
  /** `api.call` only: who may see what this change says (the sync centre shows a neutral line to roles below it). Default: owner. */
  minRole?: Access;
  /**
   * Set (ISO) in the same transaction in which the engine takes the operation for a push, cleared only when the server answers "retry".
   * While set, the operation may have reached Blink, so it can no longer be cancelled (`cancelWaitingApiCall`).
   */
  sendingAt?: string | null;
}

export interface SyncDevice {
  id: string;
  code: number;
  name: string;
  retired: boolean;
}
export interface SyncLimits {
  warn_h: number;
  block_h: number;
}

export interface BeatBody {
  device_id: string;
  pending: number;
  oldest_pending_at: string | null;
  app_version?: string;
  /** true from the beacon sent when the POS window closes (with `pending` 0 = a clean close). */
  closing?: boolean;
  /** The POS language (en | fr | ar): the language of the owner's SMS alerts. */
  lang?: string;
}
export interface BeatResponse {
  server_now: string;
  limits: SyncLimits;
  device: SyncDevice;
}

export interface WireOp {
  op_id: string;
  seq: number;
  kind: string;
  occurred_at: string;
  payload: unknown;
  staff_id: string | null;
  /** How many times the till already sent it; the server refuses an op for good after 10 failures. */
  attempts: number;
  /** Operations (by id) this one depends on: if one of them is refused, so is this one. */
  needs?: string[];
}
export interface PushBody {
  device_id: string;
  device_now: string;
  ops: WireOp[];
}
export interface WireResult {
  op_id: string;
  status: "applied" | "review" | "rejected" | "retry";
  duplicate: boolean;
  result?: unknown;
  error?: string;
  code?: string;
}
export interface PushResponse {
  server_now: string;
  results: WireResult[];
}

export interface PullResponse {
  server_now: string;
  cursor: string;
  /** The server asks for a full re-download (the tables of this response are empty). Missing = false. */
  resync?: boolean;
  tables: Record<string, { rows: Record<string, unknown>[]; deleted: string[]; next: string | null; replace: boolean }>;
}

export interface LocalStaff {
  id: string;
  name: string;
  role: "manager" | "cashier" | "repair";
  is_active: boolean;
  /** The server's PIN hash; null for inactive staff. */
  pin_verifier: string | null;
  /** Label shown instead of the role name; missing from a server that predates permissions. */
  title?: string | null;
  /** The stored permission overrides (null / missing = the role's defaults). */
  permissions?: Record<string, boolean> | null;
  updated_at: string;
}
export interface LocalSettings {
  id: string;
  name: string;
  logo: string | null;
  phone: string | null;
  pos_settings: Record<string, unknown>;
  /** Verifier of the owner till PIN (same format as a staff `pin_verifier`); only ever from the server. Missing on rows pulled earlier = none. */
  owner_pin_verifier?: string | null;
}

/** A product as the till keeps it: what selling needs, no cost fields. */
export interface LocalProduct {
  id: string;
  title: string;
  image: string;
  category: string;
  barcodes: string[];
  /** Till price. */
  price: number;
  stock: number;
  min_stock: number;
  sale_unit: string;
  updated_at: string;
  // Stage 3: what the inventory screens edit (never a cost). Optional: rows pulled before the update lack
  // them until the full re-pull.
  description?: string | null;
  photos?: string[];
  brand?: string;
  pos_price?: number | null;
  /** Carton (pack) of the product: units in one carton and the price of the whole carton. Missing on rows pulled before the update = none. */
  pack_qty?: number | null;
  pack_price?: number | null;
  /** Semi-wholesale (level 2) and wholesale (level 3) till prices. Missing = none. */
  price_2?: number | null;
  price_3?: number | null;
  /** Codes printed on the carton (`barcodes` holds unit codes only). Missing = none. */
  pack_barcodes?: string[];
  online_price?: number;
  blink_price?: number | null;
  production_date?: string | null;
  expiry_date?: string | null;
  is_available?: boolean;
  review_status?: string;
  review_note?: string | null;
  suggested_price?: number | null;
  suggestion_status?: string | null;
  library_product_id?: string | null;
  created_at?: string;
}
export interface LocalCustomer {
  id: string;
  name: string;
  phone: string | null;
  /** The fields from here to `created_at` came with Stage 2: rows pulled earlier lack them (mappers use `?? null`). */
  email?: string | null;
  address?: string | null;
  /** The buyer's legal ids (NIF, NIS, RC, AI): rows pulled before invoices lack them (read as none). */
  nif?: string | null;
  nis?: string | null;
  rc?: string | null;
  ai?: string | null;
  balance: number;
  credit_limit: number | null;
  last_reminded_at?: string | null;
  blink_user_id?: string | null;
  created_at?: string;
  updated_at: string;
}
export type LocalPack = ApiSellablePack;
/** A sale made on this till, as the receipt shows it, plus what a cancel must undo. `id` is also its operation id. */
export type LocalSale = Sale & {
  stockChanges: { productId: string; delta: number }[];
  debt: number;
  cancellation: { at: Date; reason: string; note: string | null; byName: string; /** What the cancel took off the customer's balance (may be less than `debt`). */ balanceReduced?: number } | null;
  /** The server refused this sale for good: its effects were taken back and the cashier is told. */
  refused?: { code: string | null; error: string | null } | null;
};

/** A debt payment or write-off, with the names already resolved by the server. */
export interface LocalCustomerPayment {
  id: string;
  customer_id: string;
  amount: number;
  payment_date: string;
  notes: string | null;
  kind: "payment" | "write_off";
  voided_at: string | null;
  void_reason: string | null;
  recorded_by: string | null;
  voided_by: string | null;
  updated_at: string;
}
/** A sale of a customer. Credit sales of any age; other sales for 90 days. `items` is empty outside that window. */
export interface LocalCustomerSale {
  id: string;
  customer_id: string;
  receipt_no: string;
  sale_date: string;
  payment_type: "cash" | "card" | "credit";
  total_amount: number;
  discount: number;
  amount_paid: number;
  due_date: string | null;
  cancelled_at: string | null;
  cancelled_by_name?: string | null;
  cancel_reason?: string | null;
  cancel_note?: string | null;
  refund_cash?: number | null;
  refund_credit?: number | null;
  updated_at: string;
  items: { id: string; product_title: string; unit: string; quantity: number; price: number; discount: number }[];
}
export interface LocalCustomerRepair {
  id: string;
  customer_id: string;
  ticket_number: number;
  device_model: string;
  status: string;
  final_cost: number | null;
  credit_amount: number;
  collected_at: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalExpense {
  id: string;
  category_id: string;
  description: string;
  amount: number;
  expense_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalIncome {
  id: string;
  category_id: string;
  details: string;
  amount: number;
  entry_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
/** An expense category or an income category (two tables, one shape). */
export interface LocalFinanceCategory {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}
/** What the shop owes a supplier (only those with a balance). */
export interface LocalDebtSupplier {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  last_payment_date: string | null;
}

// ─── Stage 3A: categories and the owner / manager-only cost tables ───
export interface LocalCategory {
  /** The category name (unique per store). */
  id: string;
  name: string;
  product_count: number;
}
/** Owner / manager only. `id` = product id. */
export interface LocalProductCost {
  id: string;
  last_cost: number | null;
  avg_cost: number | null;
  value_at_cost: number;
  unknown_qty: number;
  next_expiry: string | null;
  updated_at: string;
}
export type LocalBatch = StockBatch & { product_id: string; updated_at: string };
export type LocalMovement = StockMovement & { product_id: string | null; updated_at: string };

/**
 * A set of local changes, as data. The same shape describes the effect of an operation and its inverse
 * ("undo"). Applied in this order: deletes, puts, patches, stock, balances; `resetMeta` keys are forgotten.
 */
export interface UndoPlan {
  puts?: { table: string; row: Record<string, unknown> }[];
  deletes?: { table: string; id: string }[];
  patches?: { table: string; id: string; fields: Record<string, unknown> }[];
  /** Change a product's stock (positive = add). */
  stock?: { productId: string; delta: number }[];
  /** Change a supplier balance (3B). */
  balances?: { table: string; id: string; delta: number }[];
  /** Meta keys to forget so the next pull refetches (e.g. "costsCursor"). */
  resetMeta?: string[];
}
