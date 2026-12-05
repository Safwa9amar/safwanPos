import type { PosLocalDb } from "@/lib/offline/db";

/** Local tables that hold buy prices and margins. Pulled only for the owner / a manager (plan decision 1). */
export const COST_TABLES = ["product_costs", "stock_batches", "stock_movements"] as const;
export type CostTable = (typeof COST_TABLES)[number];
/** Meta key of the cost tables' own pull cursor. */
export const COSTS_CURSOR_KEY = "costsCursor";
/** The first `after` of a keyset page: every uuid is greater. */
export const ZERO_ID = "00000000-0000-0000-0000-000000000000";

/** Only the owner and managers hold costs on this PC. */
export const canHoldCosts = (posRole: string | null | undefined) => posRole === "owner" || posRole === "manager";

/** A cashier or repair member is acting: take the cost data off this PC (and forget its cursor, so it is fetched again later). */
export async function clearCosts(db: PosLocalDb): Promise<void> {
  await db.transaction("rw", [db.product_costs, db.stock_batches, db.stock_movements, db.meta], async () => {
    await Promise.all([db.product_costs.clear(), db.stock_batches.clear(), db.stock_movements.clear()]);
    await db.meta.delete(COSTS_CURSOR_KEY);
  });
}

/** Products were deleted: their cost data goes with them. */
export async function dropProductData(db: PosLocalDb, ids: string[]): Promise<void> {
  await db.product_costs.bulkDelete(ids);
  await db.stock_batches.where("product_id").anyOf(ids).delete();
  await db.stock_movements.where("product_id").anyOf(ids).delete();
}
