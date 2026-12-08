import { canSee, type Actor } from "@/lib/offline/roles";
import type { PosLocalDb } from "@/lib/offline/db";
import type { UndoPlan } from "@/lib/offline/types";

/** Local tables that hold buy prices and margins. Pulled only for the owner / staff holding `see_costs` (plan decision 1). */
export const COST_TABLES = ["product_costs", "stock_batches", "stock_movements"] as const;
export type CostTable = (typeof COST_TABLES)[number];
/** Meta key of the cost tables' own pull cursor. */
export const COSTS_CURSOR_KEY = "costsCursor";
/** The first `after` of a keyset page: every uuid is greater. */
export const ZERO_ID = "00000000-0000-0000-0000-000000000000";

/** Only the owner and staff holding `see_costs` (a manager by default) keep costs on this PC. */
export const canHoldCosts = (actor: Actor) => canSee(actor, "perm:see_costs");

/** The plan without the parts that carry cost values (rows put back or fields patched in the cost tables). */
export function scrubPlan(plan: UndoPlan): UndoPlan {
  const isCost = (t: string) => (COST_TABLES as readonly string[]).includes(t);
  return {
    ...plan,
    ...(plan.puts ? { puts: plan.puts.filter((p) => !isCost(p.table)) } : {}),
    ...(plan.patches ? { patches: plan.patches.filter((p) => !isCost(p.table)) } : {}),
    ...(plan.balances ? { balances: plan.balances.filter((b) => !isCost(b.table)) } : {}),
  };
}

/**
 * A cashier or repair member is acting: take the cost data off this PC (and forget its cursor, so it is fetched again later).
 * Also scrubs the cost values saved in the `undo` plan and `fx:` snapshot of operations the server already settled (they
 * are no longer needed). Operations still waiting keep them: they must be pushed as typed, and the rescue file is the
 * recovery path. (The queue and the rescue file therefore hold what the staff typed plus owner-entered costs still waiting to sync.)
 */
export async function clearCosts(db: PosLocalDb): Promise<void> {
  await db.transaction("rw", [db.product_costs, db.stock_batches, db.stock_movements, db.meta, db.outbox], async () => {
    await Promise.all([db.product_costs.clear(), db.stock_batches.clear(), db.stock_movements.clear()]);
    await db.meta.delete(COSTS_CURSOR_KEY);
    for (const op of await db.outbox.filter((o) => o.status !== "pending").toArray()) {
      if (op.undo) await db.outbox.update(op.opId, { undo: scrubPlan(op.undo) });
      const fx = (await db.meta.get(`fx:${op.opId}`))?.value as { effect?: UndoPlan } | undefined;
      if (fx?.effect) await db.meta.put({ key: `fx:${op.opId}`, value: { ...fx, effect: scrubPlan(fx.effect) } });
    }
  });
}

/** Products were deleted: their cost data goes with them. */
export async function dropProductData(db: PosLocalDb, ids: string[]): Promise<void> {
  await db.product_costs.bulkDelete(ids);
  await db.stock_batches.where("product_id").anyOf(ids).delete();
  await db.stock_movements.where("product_id").anyOf(ids).delete();
}
