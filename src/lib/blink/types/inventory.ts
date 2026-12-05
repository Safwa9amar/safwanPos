/** Wire shapes of blink-server `/pos/catalog/products/{id}/stock` and friends. */

export interface StockBatch {
  id: string;
  received_qty: number;
  remaining_qty: number;
  covered_qty: number;
  /** null = buy price unknown. */
  unit_cost: number | null;
  expiry_date: string | null;
  source: string;
  source_id: string | null;
  supplier_id: string | null;
  received_at: string;
}

export interface StockMovement {
  id: string;
  qty_change: number;
  qty_before: number;
  qty_after: number;
  reason: string;
  sub_reason: string | null;
  ref_type: string | null;
  ref_id: string | null;
  uncosted_qty: number;
  unknown_cost_qty: number;
  cost_total: number;
  reversed_at: string | null;
  note: string | null;
  staff_id: string | null;
  staff_name: string | null;
  created_at: string;
}

export interface ProductStock {
  stock: number;
  /** Units sold past zero, not yet covered. */
  owed: number;
  avg_cost: number | null;
  last_cost: number | null;
  value_at_cost: number;
  /** On-shelf units whose buy price is unknown. */
  unknown_qty: number;
  batches: StockBatch[];
  movements: StockMovement[];
}

export type AdjustStockBody =
  | {
      direction: "in";
      qty: number;
      sub_reason: "found" | "customer_return" | "opening" | "correction";
      unit_cost?: number;
      expiry_date?: string;
      note?: string;
    }
  | {
      direction: "out";
      qty: number;
      sub_reason: "damaged" | "lost" | "expired" | "theft" | "own_use" | "correction";
      note?: string;
    };

export interface AdjustStockResponse {
  stock: number;
  movement: StockMovement;
}

export const MOVEMENT_REASONS = [
  "sale", "sale_cancel", "online_order", "online_order_cancel", "purchase_receive", "direct_purchase",
  "direct_purchase_reverse", "repair_part", "repair_part_return", "adjustment_in", "adjustment_out",
  "import", "opening", "app_edit", "backup_restore",
] as const;
export const MOVEMENT_SUB_REASONS = [
  "damaged", "lost", "expired", "theft", "own_use", "found", "customer_return", "correction", "opening",
] as const;
export const BATCH_SOURCES = [
  "opening", "purchase_order", "direct_purchase", "adjustment", "import", "return", "backfill",
] as const;
