import { applyMoneyOp } from "@/lib/offline/effects";
import { keepMinePlan, type KeepMineInput } from "@/lib/offline/money-payloads";
import { enqueue } from "@/lib/offline/outbox";
import { clockOf, isOwnerLike, type WriteCtx } from "@/lib/offline/write-ctx";

/**
 * The owner chose their own value in an edit that clashed with a change made elsewhere. Queue a fresh
 * edit of that field: its `base` is the value the server has now (`theirs`), so it applies. Shown at once
 * (through `applyMoneyOp`, so a pull or a refusal treats it like any other edit).
 */
export async function keepMine(ctx: WriteCtx, keep: KeepMineInput) {
  const plan = keepMinePlan(keep);
  if (!plan) return { error: ctx.t("sync.money.err.not_found") };
  if (!plan.anyRole && !isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const clock = clockOf(ctx);
  const when = clock();
  const opId = crypto.randomUUID();
  await enqueue(
    ctx.db,
    {
      kind: plan.kind,
      opId,
      staffId: ctx.staffId,
      payload: plan.payload,
      apply: async () => {
        await applyMoneyOp(ctx.db, { opId, kind: plan.kind, payload: plan.payload, occurredAt: when.toISOString() });
      },
    },
    () => when
  );
  return { success: true as const };
}
