import type { UndoPlan } from "@/lib/offline/stock-types";

/** table name -> row id -> row. An in-memory picture of the local tables a plan touches (tests, and the Dexie writer's reference). */
export type TableState = Record<string, Record<string, Record<string, unknown>>>;

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const isEmptyPlan = (p: UndoPlan): boolean =>
  !(p.puts?.length || p.deletes?.length || p.patches?.length || p.stock?.length || p.balances?.length || p.resetMeta?.length);

/**
 * Applies a plan (an operation's local effect, or its undo) to an in-memory state, in the order the Dexie
 * writer must use: deletes, puts, patches, stock, balances. Returns a new state (the input is not changed)
 * and the meta keys the caller must forget. A row that is not there is skipped, never created by a patch.
 */
export function applyPlan(state: TableState, plan: UndoPlan): { state: TableState; resetMeta: string[] } {
  const next: TableState = {};
  for (const [t, rows] of Object.entries(state)) next[t] = { ...rows };
  const table = (name: string) => (next[name] ??= {});

  for (const d of plan.deletes ?? []) delete table(d.table)[d.id];
  for (const p of plan.puts ?? []) table(p.table)[String(p.row.id)] = { ...p.row };
  for (const p of plan.patches ?? []) {
    const row = table(p.table)[p.id];
    if (row) table(p.table)[p.id] = { ...row, ...p.fields };
  }
  for (const s of plan.stock ?? []) {
    const row = table("products")[s.productId];
    if (row) table("products")[s.productId] = { ...row, stock: round3(Number(row.stock ?? 0) + s.delta) };
  }
  for (const b of plan.balances ?? []) {
    const row = table(b.table)[b.id];
    if (row) table(b.table)[b.id] = { ...row, balance: round2(Number(row.balance ?? 0) + b.delta) };
  }
  return { state: next, resetMeta: [...(plan.resetMeta ?? [])] };
}

/**
 * Which refused operations to take back, in order: those that kept an undo plan, newest first, each once.
 * (The caller clears `undo` after applying it, so a second call finds nothing.)
 */
export function undoOrder<T extends { opId: string; seq: number; undo?: UndoPlan | null }>(ops: T[], refusedIds: string[]): T[] {
  const wanted = new Set(refusedIds);
  return ops.filter((o) => wanted.has(o.opId) && o.undo).sort((a, b) => b.seq - a.seq);
}
