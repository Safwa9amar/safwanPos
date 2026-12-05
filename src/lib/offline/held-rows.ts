import { opCreates, opRefs } from "@/lib/offline/op-links";
import type { PendingOpLike } from "@/lib/offline/stock-types";

/** Tables whose pulled rows must not overwrite a row a waiting operation is changing. */
export const PROTECTED_TABLES: ReadonlySet<string> = new Set(["products", "product_costs"]);

/** Ids created or changed by operations that have not been answered yet. `waiting` = the pending operations. */
export function heldIds(waiting: PendingOpLike[]): Set<string> {
  const held = new Set<string>();
  for (const op of waiting) for (const id of [...opCreates(op.kind, op.payload), ...opRefs(op.kind, op.payload)]) held.add(id);
  return held;
}

export const hasPendingKind = (waiting: PendingOpLike[], prefix: string): boolean => waiting.some((o) => o.kind.startsWith(prefix));

/**
 * The "held rows" rule: which pulled rows may be written to a local table.
 *  - products / product_costs: not the rows a waiting operation is changing (the till's own value wins until the server answers);
 *  - categories: nothing while a category change waits (the list is not replaced under it);
 *  - everything else: all rows.
 */
export function rowsToApply<R extends { id?: unknown }>(table: string, rows: R[], held: Set<string>, waiting: PendingOpLike[]): R[] {
  if (table === "categories" && hasPendingKind(waiting, "category.")) return [];
  if (PROTECTED_TABLES.has(table)) return rows.filter((r) => !held.has(String(r.id)));
  return rows;
}
