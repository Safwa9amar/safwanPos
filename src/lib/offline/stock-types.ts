import type { StockMovement } from "@/lib/blink/types/inventory";
import type { LocalProduct } from "@/lib/offline/types";

/*
 * Stage 3A local row types, kept in their own module so the shared `types.ts` is not touched yet.
 * When the stage is wired in, `LocalProductFull`'s extra fields move into `LocalProduct`, `UndoPlan` into
 * `OutboxOp.undo`, and `types.ts` re-exports the rest (plan Task A7).
 */

/** `LocalProduct` now carries the Stage 3 fields (kept as an alias for the modules written before). */
export type LocalProductFull = LocalProduct;
export type { LocalBatch, LocalCategory, LocalMovement, LocalProductCost, UndoPlan } from "@/lib/offline/types";

/** A change still waiting to be sent, shown in the stock history. */
export type WaitingMovement = StockMovement & { waiting: true };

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
