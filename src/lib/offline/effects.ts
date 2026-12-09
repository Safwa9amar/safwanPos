import { NEEDS_RESYNC, type PosLocalDb } from "@/lib/offline/db";
import { COST_TABLES } from "@/lib/offline/costs";
import { applyPlan, type TableState } from "@/lib/offline/op-undo";
import { fieldKind, sameValue } from "@/lib/offline/same-value";
import type { SnapFx } from "@/lib/offline/snapshot-types";
import type { LocalSale, OutboxOp, UndoPlan } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";

/**
 * The effect of queued operations on this till's local copy (stock, customer balances).
 * ONE place for it: recording a sale, cancelling it, undoing a refused operation and re-applying what is
 * still waiting after a pull all go through here, so they cannot drift apart.
 * Every function must run inside a transaction over `db.tables` (callers open it).
 */

/** Which rows a pull just overwrote (only those lose the waiting operations' effect). A table not listed was not touched. */
export type TouchedSet = ReadonlySet<string> | "all";
export interface Touched {
  products: TouchedSet;
  customers: TouchedSet;
  customerPayments?: TouchedSet;
  expenses?: TouchedSet;
  income?: TouchedSet;
  expenseCategories?: TouchedSet;
  incomeCategories?: TouchedSet;
  /** Stage 3A: the product categories and the owner / manager cost rows. */
  categories?: TouchedSet;
  product_costs?: TouchedSet;
  /** Stage 3B. */
  suppliers?: TouchedSet;
  supplier_payments?: TouchedSet;
  supplier_credits?: TouchedSet;
  purchase_orders?: TouchedSet;
  direct_purchases?: TouchedSet;
  invoices?: TouchedSet;
  /** false = the acting role cannot hold costs: the cost tables are never (re-)written (default true). */
  costs?: boolean;
}
export const EVERYTHING: Touched = {
  products: "all",
  customers: "all",
  customerPayments: "all",
  expenses: "all",
  income: "all",
  expenseCategories: "all",
  incomeCategories: "all",
  categories: "all",
  product_costs: "all",
  suppliers: "all",
  supplier_payments: "all",
  supplier_credits: "all",
  purchase_orders: "all",
  direct_purchases: "all",
  invoices: "all",
};
/** The tables a pull tracks for `reapplyPending`. */
export const TOUCH_TABLES = ["products", "customers", "customerPayments", "expenses", "income", "expenseCategories", "incomeCategories", "categories", "product_costs", "suppliers", "supplier_payments", "supplier_credits", "purchase_orders", "direct_purchases", "invoices"] as const;
export type TouchTable = (typeof TOUCH_TABLES)[number];

/** `only` undefined = "no filter" (a write on this till): everything counts as touched. */
const touchedIn = (only: Touched | undefined, table: TouchTable, id: string): boolean => {
  if (!only) return true;
  const set = only[table];
  return set === "all" || (set !== undefined && set.has(id));
};

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

async function moveStock(db: PosLocalDb, changes: LocalSale["stockChanges"], sign: 1 | -1, only?: Touched) {
  for (const change of changes) {
    if (!touchedIn(only, "products", change.productId)) continue;
    const p = await db.products.get(change.productId);
    if (p) await db.products.update(p.id, { stock: round3(p.stock + sign * change.delta) });
  }
}

async function moveBalance(db: PosLocalDb, customerId: string | null, delta: number, only?: Touched) {
  if (!customerId || delta === 0 || !touchedIn(only, "customers", customerId)) return;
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
  if (!(sale.debt > 0) || !sale.customerId || !touchedIn(only, "customers", sale.customerId)) return 0;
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
  if (TOUCH_TABLES.every((t) => touched[t] === undefined || (touched[t] instanceof Set && touched[t].size === 0))) return;
  const ops = await db.outbox.where("status").equals("pending").sortBy("seq");
  for (const op of ops) {
    if (op.kind === "sale.create") {
      const sale = await db.sales.get(op.opId);
      if (sale) await applySaleCreate(db, sale, touched);
    } else if (op.kind === "sale.cancel") {
      const id = (op.payload as { sale_id?: string } | null)?.sale_id;
      const sale = id ? await db.sales.get(id) : undefined;
      if (sale) await applySaleCancel(db, sale, touched);
    } else if (isMoneyKind(op.kind)) {
      await applyMoneyOp(db, op, touched);
    } else if (isCatalogKind(op.kind)) {
      await applyCatalogOp(db, op, touched);
    }
  }
}

/**
 * The server refused these operations for good: take their effect off this till and keep the reason
 * on the sale, so the cashier sees why. A refused cancel makes the sale stand again.
 */
export async function undoRefused(db: PosLocalDb, ops: OutboxOp[]): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    // Newest first: a chain (a payment then its void, two edits of one field) unwinds in reverse, so each undo
    // finds the state its operation left.
    for (const op of [...ops].sort((a, b) => b.seq - a.seq)) {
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
      } else if (isMoneyKind(op.kind)) {
        await undoMoneyOp(db, op);
        await db.meta.delete(fxKey(op.opId));
      } else if (isCatalogKind(op.kind)) {
        await undoCatalogOp(db, op);
        await db.meta.delete(fxKey(op.opId));
      }
    }
  });
}

/**
 * The server did not carry out a delete it was asked for (the row changed, or a rule says no: result
 * `deleted: false`, a `delete_skipped` review item): the row stands again on this till.
 */
export async function undoReviewed(db: PosLocalDb, ops: OutboxOp[]): Promise<void> {
  // A product edit that clashed: the server kept its own value for those fields (and may not have touched the row,
  // so no pull would bring it). Ask for a full download on the next round (the copy stays readable meanwhile).
  if (ops.some((o) => o.kind === "product.update" || o.kind === "supplier.update")) await db.meta.put({ key: NEEDS_RESYNC, value: true });
  const resultOf = (o: OutboxOp) => (o.result ?? null) as { deleted?: boolean; already_gone?: boolean; payment_id?: string | null } | null;
  const skipped = ops.filter((o) => o.kind.endsWith(".delete") && isMoneyKind(o.kind) && resultOf(o)?.deleted === false && !resultOf(o)?.already_gone);
  // A write-off with nothing to forgive: the server recorded no payment, so the one made here must go (and its amount comes back).
  const ghosts = ops.filter((o) => o.kind === "customer.writeoff" && resultOf(o) && resultOf(o)?.payment_id == null);
  // A payment edit the server held whole (its row had changed): nothing of the edit was applied, so take it off this PC.
  // A review that DID apply the edit (it overpaid the supplier: the server answers with `payment_id` and the new balance) keeps its local effect.
  const held = ops.filter((o) => o.kind === "supplier.payment.update" && !resultOf(o)?.payment_id);
  await db.transaction("rw", db.tables, async () => {
    for (const op of [...held].sort((a, b) => b.seq - a.seq)) await undoCatalogOp(db, op);
    for (const op of [...skipped, ...ghosts].sort((a, b) => b.seq - a.seq)) await undoMoneyOp(db, op);
    // The server has settled these: their saved effect is no longer needed.
    if (ops.length) await db.meta.bulkDelete(ops.map((o) => fxKey(o.opId)));
  });
}

// ─── Daily money (stage 2): customers, payments, expenses, income, categories ───
// Same two moves as for sales: `applyMoneyOp` is the effect of one queued operation (when it is written, and
// again after a pull overwrote the rows it touched), `undoMoneyOp` takes it back (refused, or a delete the
// server skipped). The write functions (customer-writes.ts, finance-writes.ts) call `applyMoneyOp` inside the
// enqueue transaction, after `saveFx` stored the local row / the row a delete removed.

type MoneyOp = Pick<OutboxOp, "opId" | "kind" | "payload" | "occurredAt">;

const MONEY_KINDS = new Set([
  "customer.create",
  "customer.update",
  "customer.delete",
  "customer.payment",
  "customer.writeoff",
  "customer.payment.void",
  "customer.remind",
  "expense.create",
  "expense.update",
  "expense.delete",
  "income.create",
  "income.update",
  "income.delete",
  "finance_category.create",
  "finance_category.update",
  "finance_category.delete",
]);
export const isMoneyKind = (kind: string): boolean => MONEY_KINDS.has(kind);

/** What a write stored about an operation so its effect can be rebuilt or taken back. */
export interface Fx {
  /** The local row a create made (kept so a full re-download can put it back while it waits). */
  row?: Record<string, unknown>;
  /** What a delete removed (a refused or skipped delete puts it back). */
  prior?: Record<string, unknown>;
  /** A deleted customer's payments. */
  payments?: Record<string, unknown>[];
  /** Shown as "voided by". */
  userName?: string;
  /** Catalog kinds: the local effect of the operation, as data (the undo plan is kept on the outbox row). */
  effect?: UndoPlan;
  /** `api.call` operations: the optimistic snapshot patches, the keys to refresh and the temp ids (see api-call.ts). */
  snap?: SnapFx;
}
export const fxKey = (opId: string) => `fx:${opId}`;
export const saveFx = (db: PosLocalDb, opId: string, fx: Fx) => db.meta.put({ key: fxKey(opId), value: fx });
const loadFx = async (db: PosLocalDb, opId: string): Promise<Fx> => ((await db.meta.get(fxKey(opId)))?.value as Fx | undefined) ?? {};

type Dict = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTable = import("dexie").Table<any, string>;

/** The table an operation of a finance kind works on. */
function financeTable(db: PosLocalDb, kind: string, p: Dict): { table: AnyTable; id: string; touch: TouchTable } | null {
  if (kind.startsWith("expense.")) return { table: db.expenses, id: String(p.expense_id), touch: "expenses" };
  if (kind.startsWith("income.")) return { table: db.income, id: String(p.income_id), touch: "income" };
  if (kind.startsWith("finance_category.")) {
    const expense = p.type === "expense";
    return { table: expense ? db.expenseCategories : db.incomeCategories, id: String(p.category_id), touch: expense ? "expenseCategories" : "incomeCategories" };
  }
  return null;
}

async function putIfMissing(table: AnyTable, row: Dict | undefined) {
  if (row && !(await table.get(String(row.id)))) await table.put(row);
}

export async function applyMoneyOp(db: PosLocalDb, op: MoneyOp, only?: Touched): Promise<void> {
  const p = (op.payload ?? {}) as Dict;
  const fx = await loadFx(db, op.opId);
  const when = op.occurredAt;

  switch (op.kind) {
    case "customer.create":
      await putIfMissing(db.customers, fx.row);
      return;
    case "customer.update": {
      const id = String(p.customer_id);
      if (touchedIn(only, "customers", id) && (await db.customers.get(id))) await db.customers.update(id, { ...(p.changes as Dict), updated_at: when });
      return;
    }
    case "customer.delete": {
      const id = String(p.customer_id);
      if (!touchedIn(only, "customers", id)) return;
      await db.customerPayments.where("customer_id").equals(id).delete();
      await db.customers.delete(id);
      return;
    }
    case "customer.payment":
    case "customer.writeoff": {
      const customerId = String(p.customer_id);
      await putIfMissing(db.customerPayments, fx.row);
      await moveBalance(db, customerId, -roundMoney(Number(p.amount)), only);
      return;
    }
    case "customer.payment.void": {
      const payment = await db.customerPayments.get(String(p.payment_id));
      if (!payment) return;
      if (touchedIn(only, "customerPayments", payment.id)) {
        await db.customerPayments.update(payment.id, { voided_at: when, void_reason: String(p.reason ?? ""), voided_by: fx.userName ?? null });
      }
      await moveBalance(db, payment.customer_id, roundMoney(payment.amount), only);
      return;
    }
    case "customer.remind": {
      const id = String(p.customer_id);
      if (touchedIn(only, "customers", id) && (await db.customers.get(id))) await db.customers.update(id, { last_reminded_at: when });
      return;
    }
  }

  const f = financeTable(db, op.kind, p);
  if (!f) return;
  if (op.kind.endsWith(".create")) await putIfMissing(f.table, fx.row);
  else if (op.kind.endsWith(".update")) {
    if (touchedIn(only, f.touch, f.id) && (await f.table.get(f.id))) await f.table.update(f.id, { ...(p.changes as Dict), updated_at: when });
  } else if (op.kind.endsWith(".delete")) {
    if (touchedIn(only, f.touch, f.id)) await f.table.delete(f.id);
  }
}

/** Puts back the fields an edit changed, unless something else has changed them since. */
async function revertEdit(table: AnyTable, id: string, changes: Dict, base: Dict) {
  const row = (await table.get(id)) as Dict | undefined;
  if (!row) return;
  const back: Dict = {};
  for (const [field, mine] of Object.entries(changes)) if (row[field] === mine) back[field] = base[field] ?? null;
  if (Object.keys(back).length) await table.update(id, back);
}

export async function undoMoneyOp(db: PosLocalDb, op: MoneyOp): Promise<void> {
  const p = (op.payload ?? {}) as Dict;
  const fx = await loadFx(db, op.opId);

  switch (op.kind) {
    case "customer.create":
      await db.customers.delete(String(p.customer_id));
      return;
    case "customer.update":
      await revertEdit(db.customers, String(p.customer_id), (p.changes ?? {}) as Dict, (p.base ?? {}) as Dict);
      return;
    case "customer.delete":
      await putIfMissing(db.customers, fx.prior);
      for (const pay of fx.payments ?? []) await putIfMissing(db.customerPayments, pay);
      return;
    case "customer.payment":
    case "customer.writeoff": {
      const payment = await db.customerPayments.get(String(p.payment_id));
      await db.customerPayments.delete(String(p.payment_id));
      if (payment) await moveBalance(db, payment.customer_id, roundMoney(payment.amount));
      else await moveBalance(db, String(p.customer_id), roundMoney(Number(p.amount)));
      return;
    }
    case "customer.payment.void": {
      const payment = await db.customerPayments.get(String(p.payment_id));
      if (!payment || !payment.voided_at) return;
      await db.customerPayments.update(payment.id, { voided_at: null, void_reason: null, voided_by: null });
      await moveBalance(db, payment.customer_id, -roundMoney(payment.amount));
      return;
    }
    case "customer.remind":
      return;
  }

  const f = financeTable(db, op.kind, p);
  if (!f) return;
  if (op.kind.endsWith(".create")) await f.table.delete(f.id);
  else if (op.kind.endsWith(".update")) await revertEdit(f.table, f.id, (p.changes ?? {}) as Dict, (p.base ?? {}) as Dict);
  else if (op.kind.endsWith(".delete")) await putIfMissing(f.table, fx.prior);
}


// ─── Products, categories and stock (stage 3A) ───
// The same two moves again. The write functions (catalog-ops.ts) build an `effect` and an `undo` plan
// (catalog-payloads.ts), store the effect with `saveFx` and the undo on the outbox row, and call `applyCatalogOp`
// inside the enqueue transaction. A pull that overwrote the rows re-applies the effect; a refusal runs the undo
// (a dependent refused with `depends_on_rejected` arrives here too, like its root). The plans are run by
// `applyPlan` (op-undo.ts): the rows they touch are read into memory, the plan is applied, the changes are written back.


/** Products, categories and stock (3A) and suppliers and purchases (3B): one mechanism (an effect saved with `saveFx`, an undo plan on the operation). */
const CATALOG_KINDS = new Set([
  "product.create", "product.update", "product.delete", "category.save", "category.delete", "stock.adjust",
  "supplier.create", "supplier.update", "supplier.delete", "supplier.payment.create", "supplier.payment.update", "supplier.payment.delete",
  "po.create", "po.receive", "po.delete", "directPurchase.create", "directPurchase.delete",
  "invoice.create", "invoice.update",
]);
export const isCatalogKind = (kind: string): boolean => CATALOG_KINDS.has(kind);

const PLAN_TABLES = ["products", "product_costs", "categories", "stock_batches", "stock_movements", "suppliers", "supplier_payments", "supplier_credits", "purchase_orders", "direct_purchases", "invoices"] as const;
type PlanTable = (typeof PLAN_TABLES)[number];
const touchTableOf = (t: string): TouchTable | null => ((TOUCH_TABLES as readonly string[]).includes(t) ? (t as TouchTable) : null);

/** The rows a plan names, as an in-memory picture. */
async function loadPlanState(db: PosLocalDb, plan: UndoPlan): Promise<TableState> {
  const want = new Map<string, Set<string>>();
  const add = (t: string, id: string) => (want.get(t) ?? want.set(t, new Set()).get(t)!).add(id);
  for (const d of plan.deletes ?? []) add(d.table, d.id);
  for (const p of plan.puts ?? []) add(p.table, String(p.row.id));
  for (const p of plan.patches ?? []) add(p.table, p.id);
  for (const s of plan.stock ?? []) add("products", s.productId);
  for (const b of plan.balances ?? []) add(b.table, b.id);
  const state: TableState = {};
  for (const [t, ids] of want) {
    const table = (db as unknown as Record<string, AnyTable | undefined>)[t];
    if (!table || !(PLAN_TABLES as readonly string[]).includes(t)) continue;
    state[t] = {};
    for (const id of ids) {
      const row = await table.get(id);
      if (row) state[t][id] = row as Dict;
    }
  }
  return state;
}

/**
 * Runs a plan on the local tables. `only` (after a pull): just the rows the pull overwrote, and a row a plan
 * puts is added only when it is missing (the server has not got it yet). Rows of tables a pull does not track
 * (batches, movements) are left alone then.
 */
async function runPlan(db: PosLocalDb, plan: UndoPlan, only?: Touched): Promise<void> {
  const keep = (table: string, id: string) => {
    if (!only) return true;
    const t = touchTableOf(table);
    return t !== null && touchedIn(only, t, id);
  };
  // A cashier / repair member must never get buy prices back on this PC (`clearCosts` took them off): skip cost tables.
  const costBlocked = (table: string) => only?.costs === false && (COST_TABLES as readonly string[]).includes(table);
  const before = await loadPlanState(db, plan);
  const filtered: UndoPlan = {
    deletes: (plan.deletes ?? []).filter((d) => keep(d.table, d.id)),
    // After a pull a row is put back when it is missing, or when the pull just overwrote it with the server's older copy.
    puts: (plan.puts ?? []).filter((p) => {
      if (costBlocked(p.table)) return false;
      if (!only) return true;
      const id = String(p.row.id);
      if (!before[p.table]?.[id]) return true;
      return keep(p.table, id) && touchTableOf(p.table) !== null && !["products", "product_costs", "categories"].includes(p.table);
    }),
    patches: (plan.patches ?? []).filter((p) => !costBlocked(p.table) && keep(p.table, p.id)),
    stock: (plan.stock ?? []).filter((s) => keep("products", s.productId)),
    balances: (plan.balances ?? []).filter((b) => !costBlocked(b.table) && keep(b.table, b.id)),
  };
  const { state } = applyPlan(before, filtered);
  for (const [t, rows] of Object.entries(state)) {
    const table = (db as unknown as Record<string, AnyTable | undefined>)[t];
    if (!table) continue;
    const had = before[t] ?? {};
    for (const id of new Set([...Object.keys(had), ...Object.keys(rows)])) {
      if (rows[id] && rows[id] !== had[id]) await table.put(rows[id]);
      else if (!rows[id] && had[id]) await table.delete(id);
    }
  }
}

/** The effect of one queued catalog operation (on write, and again after a pull overwrote the rows it touches). */
export async function applyCatalogOp(db: PosLocalDb, op: Pick<OutboxOp, "opId">, only?: Touched): Promise<void> {
  const fx = await loadFx(db, op.opId);
  if (fx.effect) await runPlan(db, fx.effect, only);
}

/**
 * A refused catalog operation (or one refused with its root): take the effect back. An edit's fields are put
 * back only while they still hold what the edit wrote, so a newer value from the server is not overwritten.
 */
export async function undoCatalogOp(db: PosLocalDb, op: Pick<OutboxOp, "opId" | "undo">): Promise<void> {
  const plan = op.undo;
  if (!plan) return;
  const fx = await loadFx(db, op.opId);
  const wrote = new Map((fx.effect?.patches ?? []).map((p) => [`${p.table}/${p.id}`, p.fields]));
  const guarded: UndoPlan = {
    ...plan,
    patches: await Promise.all(
      (plan.patches ?? []).map(async (p) => {
        const mine = wrote.get(`${p.table}/${p.id}`);
        if (!mine) return p;
        const row = ((await (db as unknown as Record<string, AnyTable | undefined>)[p.table]?.get(p.id)) ?? {}) as Dict;
        return { ...p, fields: Object.fromEntries(Object.entries(p.fields).filter(([f]) => !(f in mine) || sameValue(row[f], mine[f], fieldKind(f)))) };
      })
    ),
  };
  await runPlan(db, guarded);
  for (const key of plan.resetMeta ?? []) await db.meta.delete(key);
}
