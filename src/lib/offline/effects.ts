import type { PosLocalDb } from "@/lib/offline/db";
import type { LocalSale, OutboxOp } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";

/**
 * The effect of queued operations on this till's local copy (stock, customer balances).
 * ONE place for it: recording a sale, cancelling it, undoing a refused operation and re-applying what is
 * still waiting after a pull all go through here, so they cannot drift apart.
 * Every function must run inside a transaction over `db.tables` (callers open it).
 */

/** Which rows a pull just overwrote (only those lose the waiting operations' effect). */
export interface Touched {
  products: ReadonlySet<string> | "all";
  customers: ReadonlySet<string> | "all";
}
export const EVERYTHING: Touched = { products: "all", customers: "all" };

const has = (set: ReadonlySet<string> | "all" | undefined, id: string) => set === undefined || set === "all" || set.has(id);
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

async function moveStock(db: PosLocalDb, changes: LocalSale["stockChanges"], sign: 1 | -1, only?: Touched) {
  for (const change of changes) {
    if (!has(only?.products, change.productId)) continue;
    const p = await db.products.get(change.productId);
    if (p) await db.products.update(p.id, { stock: round3(p.stock + sign * change.delta) });
  }
}

async function moveBalance(db: PosLocalDb, customerId: string | null, delta: number, only?: Touched) {
  if (!customerId || delta === 0 || !has(only?.customers, customerId)) return;
  const c = await db.customers.get(customerId);
  if (c) await db.customers.update(c.id, { balance: roundMoney(c.balance + delta) });
}

/** A sale rung up: stock goes down, a credit customer owes more. */
export async function applySaleCreate(db: PosLocalDb, sale: Pick<LocalSale, "stockChanges" | "debt" | "customerId">, only?: Touched): Promise<void> {
  await moveStock(db, sale.stockChanges, 1, only);
  if (sale.debt > 0) await moveBalance(db, sale.customerId, sale.debt, only);
}

/** Takes a sale's effect back (a refused sale). */
export async function undoSaleCreate(db: PosLocalDb, sale: Pick<LocalSale, "stockChanges" | "debt" | "customerId">): Promise<void> {
  await moveStock(db, sale.stockChanges, -1);
  if (sale.debt > 0) await moveBalance(db, sale.customerId, -sale.debt);
}

/**
 * A sale cancelled: stock goes back, and the customer's balance drops by `min(debt, max(balance, 0))`
 * (never pushes a negative balance up to 0; same as the server). Returns what was taken off the balance.
 */
export async function applySaleCancel(db: PosLocalDb, sale: Pick<LocalSale, "stockChanges" | "debt" | "customerId">, only?: Touched): Promise<number> {
  await moveStock(db, sale.stockChanges, -1, only);
  if (!(sale.debt > 0) || !sale.customerId || !has(only?.customers, sale.customerId)) return 0;
  const c = await db.customers.get(sale.customerId);
  if (!c) return 0;
  const reduced = roundMoney(Math.min(sale.debt, Math.max(c.balance, 0)));
  await db.customers.update(c.id, { balance: roundMoney(c.balance - reduced) });
  return reduced;
}

/** A refused cancel: the sale stands again. */
export async function undoSaleCancel(db: PosLocalDb, sale: Pick<LocalSale, "stockChanges" | "debt" | "customerId" | "cancellation">): Promise<void> {
  await moveStock(db, sale.stockChanges, 1);
  const back = sale.cancellation?.balanceReduced ?? sale.debt;
  if (back > 0) await moveBalance(db, sale.customerId, back);
}

/**
 * After a pull overwrote products / customers with the server's values, put back what operations still
 * waiting to be sent have done (server value, plus what is waiting). Only the rows the pull touched:
 * an untouched row already carries the effect. Applied operations are not re-applied: the server has them.
 */
export async function reapplyPending(db: PosLocalDb, touched: Touched): Promise<void> {
  if (touched.products instanceof Set && touched.products.size === 0 && touched.customers instanceof Set && touched.customers.size === 0) return;
  const ops = await db.outbox.where("status").equals("pending").sortBy("seq");
  for (const op of ops) {
    if (op.kind === "sale.create") {
      const sale = await db.sales.get(op.opId);
      if (sale) await applySaleCreate(db, sale, touched);
    } else if (op.kind === "sale.cancel") {
      const id = (op.payload as { sale_id?: string } | null)?.sale_id;
      const sale = id ? await db.sales.get(id) : undefined;
      if (sale) await applySaleCancel(db, sale, touched);
    }
  }
}

/**
 * The server refused these operations for good: take their effect off this till and keep the reason
 * on the sale, so the cashier sees why. A refused cancel makes the sale stand again.
 */
export async function undoRefused(db: PosLocalDb, ops: OutboxOp[]): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
      const refusal = { code: op.code, error: op.error };
      if (op.kind === "sale.create") {
        const sale = await db.sales.get(op.opId);
        if (!sale || sale.refused) continue;
        // A cancel already took the sale's effect off: only the mark is left to set.
        if (!sale.cancellation) await undoSaleCreate(db, sale);
        await db.sales.update(sale.id, { refused: refusal });
      } else if (op.kind === "sale.cancel") {
        const id = (op.payload as { sale_id?: string } | null)?.sale_id;
        const sale = id ? await db.sales.get(id) : undefined;
        if (!sale?.cancellation) continue;
        if (!sale.refused) await undoSaleCancel(db, sale);
        await db.sales.update(sale.id, { cancellation: null });
      }
    }
  });
}
