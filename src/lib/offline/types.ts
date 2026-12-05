import type { ApiSellablePack, Sale } from "@/lib/blink/types/sales";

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
  updated_at: string;
}
export interface LocalSettings {
  id: string;
  name: string;
  logo: string | null;
  phone: string | null;
  pos_settings: Record<string, string>;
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
}
export interface LocalCustomer {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  credit_limit: number | null;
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
