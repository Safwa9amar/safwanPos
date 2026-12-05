import type { StockBatch, StockMovement } from "@/lib/blink/types/inventory";
import type { LocalProduct } from "@/lib/offline/types";

/*
 * Stage 3A local row types, kept in their own module so the shared `types.ts` is not touched yet.
 * When the stage is wired in, `LocalProductFull`'s extra fields move into `LocalProduct`, `UndoPlan` into
 * `OutboxOp.undo`, and `types.ts` re-exports the rest (plan Task A7).
 */

/** A product with the editable fields Stage 3A adds. Optional: rows pulled before the update lack them until the full re-pull. */
export interface LocalProductFull extends LocalProduct {
  description?: string | null;
  photos?: string[];
  brand?: string;
  pos_price?: number | null;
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

export interface LocalCategory {
  /** The category name (unique per store). */
  id: string;
  name: string;
  product_count: number;
}

/** Owner / manager only (plan decision 1). `id` = product id. */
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
/** A change still waiting to be sent, shown in the stock history. */
export type WaitingMovement = StockMovement & { waiting: true };

/**
 * A set of local changes, as data. The same shape describes the effect of an operation and its inverse
 * ("undo"), so applying `effect` then `undo` gives back what was there (see `op-undo.ts`).
 * Applied in this order: deletes, puts, patches, stock, balances; then `resetMeta` is returned to the caller.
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

/** A row of the `id_aliases` pull table: the till's id was merged into an existing row. */
export interface AliasRow {
  /** The id the till invented. */
  id: string;
  server_id: string;
  entity: string;
}

/** The part of a queued operation the pure helpers need. */
export interface PendingOpLike {
  opId: string;
  seq?: number;
  kind: string;
  payload: unknown;
  staffId?: string | null;
  occurredAt?: string;
}
