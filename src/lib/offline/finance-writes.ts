import type { Table } from "dexie";

import { applyMoneyOp, saveFx, type Fx } from "@/lib/offline/effects";
import { peopleOf } from "@/lib/offline/finance-data";
import {
  FINANCE_CFG,
  buildCategoryCreate,
  buildCategoryDelete,
  buildCategoryUpdate,
  buildEntryCreate,
  buildEntryDelete,
  buildEntryUpdate,
  parseCategoryValues,
  parseEntryValues,
  type FinanceType,
} from "@/lib/offline/money-payloads";
import { enqueue } from "@/lib/offline/outbox";
import type { LocalFinanceCategory } from "@/lib/offline/types";
import { clockOf, isOwnerLike, isOwnerOrManager, type WriteCtx } from "@/lib/offline/write-ctx";

export type { FinanceType };

/*
 * Expenses and other income share one code path (they differ only in field names). Same signatures and
 * result shapes as the old server actions, plus the `type` argument. Effects: effects.ts (`applyMoneyOp`).
 */

async function queue(ctx: WriteCtx, kind: string, payload: unknown, fx: Fx = {}) {
  const clock = clockOf(ctx);
  const when = clock();
  const opId = crypto.randomUUID();
  return enqueue(
    ctx.db,
    {
      kind,
      opId,
      staffId: ctx.staffId,
      payload,
      apply: async () => {
        await saveFx(ctx.db, opId, fx);
        await applyMoneyOp(ctx.db, { opId, kind, payload, occurredAt: when.toISOString() });
      },
    },
    () => when
  );
}

const asDict = (row: unknown) => row as Record<string, unknown>;

/** Create (no `id`) or edit (`id`) an expense / income entry. Values as the form's FormData entries. */
export async function upsertEntry(ctx: WriteCtx, type: FinanceType, values: Record<string, unknown>) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const cfg = FINANCE_CFG[type];
  const parsed = parseEntryValues(type, values);
  if (!parsed.ok) return { errors: parsed.errors };
  const v = parsed.v;
  if (!(await ctx.db.table(cfg.categories).get(v.categoryId))) return { errors: { categoryId: [ctx.t("sync.money.err.category_not_found")] } };

  const people = peopleOf(await ctx.db.income.toArray(), await ctx.db.expenses.toArray());

  if (!v.id) {
    const built = buildEntryCreate(type, crypto.randomUUID(), v, people, { staffId: ctx.staffId, when: clockOf(ctx)() });
    await queue(ctx, `${type}.create`, built.payload, { row: asDict(built.row) });
    return { success: true as const };
  }

  const table = ctx.db.table(cfg.table) as Table<Record<string, unknown>, string>;
  const current = await table.get(v.id);
  if (!current) return { error: ctx.t("sync.money.err.not_found") };
  const edit = buildEntryUpdate(type, current, v, people);
  if (!edit) return { success: true as const };
  await queue(ctx, `${type}.update`, edit.payload);
  return { success: true as const };
}

/** Deleting an expense is owner / manager only (as on the server); income follows the finance screens' roles. */
export async function deleteEntry(ctx: WriteCtx, type: FinanceType, id: string) {
  if (!(type === "expense" ? isOwnerOrManager(ctx.role) : isOwnerLike(ctx.role))) return { error: ctx.t("sync.money.err.role_denied") };
  const table = ctx.db.table(FINANCE_CFG[type].table) as Table<Record<string, unknown>, string>;
  const current = await table.get(id);
  if (!current) return { success: true as const };
  await queue(ctx, `${type}.delete`, buildEntryDelete(type, current), { prior: current });
  return { success: true as const };
}

/** Create (no `id`) or rename (`id`) a category of expenses or of income. */
export async function upsertCategory(ctx: WriteCtx, type: FinanceType, values: Record<string, unknown>) {
  if (!isOwnerLike(ctx.role)) return { message: ctx.t("sync.money.err.role_denied") };
  const parsed = parseCategoryValues(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { id } = parsed.data;
  const name = parsed.data.name.trim();
  const table = ctx.db.table(FINANCE_CFG[type].categories) as Table<LocalFinanceCategory, string>;
  if ((await table.toArray()).some((c) => c.id !== id && c.name === name)) return { errors: { name: [ctx.t("sync.money.err.category_duplicate")] } };

  if (!id) {
    const built = buildCategoryCreate(type, crypto.randomUUID(), name, clockOf(ctx)());
    await queue(ctx, "finance_category.create", built.payload, { row: asDict(built.row) });
    return { success: true as const };
  }
  const current = await table.get(id);
  if (!current) return { message: ctx.t("sync.money.err.not_found") };
  const edit = buildCategoryUpdate(type, current, name);
  if (!edit) return { success: true as const };
  await queue(ctx, "finance_category.update", edit.payload);
  return { success: true as const };
}

export async function deleteCategory(ctx: WriteCtx, type: FinanceType, id: string) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const cfg = FINANCE_CFG[type];
  const table = ctx.db.table(cfg.categories) as Table<LocalFinanceCategory, string>;
  const current = await table.get(id);
  if (!current) return { success: true as const };
  const used = await (ctx.db.table(cfg.table) as Table<{ category_id: string }, string>).filter((e) => e.category_id === id).count();
  if (used > 0) return { error: ctx.t("sync.money.err.category_in_use") };
  await queue(ctx, "finance_category.delete", buildCategoryDelete(type, current), { prior: asDict(current) });
  return { success: true as const };
}
