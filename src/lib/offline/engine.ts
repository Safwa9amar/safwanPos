import type { Table } from "dexie";

import { sendBisecting } from "@/lib/offline/bisect-send";
import { settleApiCalls, settlePendingApplied } from "@/lib/offline/api-call";
import { aliasMap, aliasPayload, aliasPlan, aliasSaleChanges, aliasSalePayload, planAliases } from "@/lib/offline/alias-apply";
import { customerAliases, mergeCustomers } from "@/lib/offline/customer-merge";
import { COSTS_CURSOR_KEY, COST_TABLES, ZERO_ID, clearCosts, dropProductData } from "@/lib/offline/costs";
import { NEEDS_RESYNC, getDeviceId, getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { EVERYTHING, fxKey, type Fx, TOUCH_TABLES, reapplyPending, undoRefused, undoReviewed, type Touched, type TouchedSet } from "@/lib/offline/effects";
import { capNeeds } from "@/lib/offline/op-links";
import { aliasSupplierPayload } from "@/lib/offline/supplier-op-links";
import { clampClockSeen, nextClockSeen } from "@/lib/offline/offline-state";
import { applyResultsDetailed, markSending, oldestPendingAt, pendingCount, pendingOps, pruneApplied } from "@/lib/offline/outbox";
import { pruneSales } from "@/lib/offline/till-sales";
import { TransportError, type SyncTransport, type TransportErrorKind } from "@/lib/offline/transport";
import type { AliasRow } from "@/lib/offline/stock-types";
import type { PullResponse, SyncLimits, WireResult } from "@/lib/offline/types";

export interface SyncState {
  /** Decided by reaching Blink, never by `navigator.onLine` (true on a Wi-Fi without internet). */
  connectivity: "unknown" | "online" | "offline";
  phase: "idle" | "pushing" | "pulling";
  /** Progress of the current push: `done` of `total`. */
  done: number;
  total: number;
  pending: number;
  lastSyncAt: string | null;
  problem: Exclude<TransportErrorKind, "offline"> | null;
  device: { code: number; name: string } | null;
  /** Operations the server refused since this app opened (the header toasts when it grows). */
  refusedTotal: number;
}

export const INITIAL_SYNC_STATE: SyncState = {
  connectivity: "unknown",
  phase: "idle",
  done: 0,
  total: 0,
  pending: 0,
  lastSyncAt: null,
  problem: null,
  device: null,
  refusedTotal: 0,
};

const PUSH_BATCH = 50;

/** The path of the queued call that saves the offline hours (`/settings/offline`). */
export const OFFLINE_LIMITS_PATH = "/pos/settings/offline";
const limitsChangeWaiting = async (db: PosLocalDb): Promise<boolean> =>
  (await db.outbox.where("kind").equals("api.call").filter((o) => o.status === "pending" && (o.payload as { path?: string } | null)?.path === OFFLINE_LIMITS_PATH).count()) > 0;

/** Code and text kept on an operation the server could not read (HTTP 400 even when sent alone). */
export const QUARANTINE_CODE = "till_unreadable";
export const QUARANTINE_ERROR = "Blink could not read this operation (HTTP 400), so it was set aside.";
/** The server rejected the request as malformed (schema), as opposed to refusing an operation. */
export const isBadRequest = (e: unknown): boolean => e instanceof TransportError && e.status === 400;

/** Local tables a pull may write. A table the server sends that is not listed here is ignored (older app, newer server). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pullTables = (db: PosLocalDb): Record<string, Table<any, string>> => ({
  staff: db.staff,
  settings: db.settings,
  products: db.products,
  customers: db.customers,
  packs: db.packs,
  customerPayments: db.customerPayments,
  customerSales: db.customerSales,
  customerRepairs: db.customerRepairs,
  expenses: db.expenses,
  expenseCategories: db.expenseCategories,
  income: db.income,
  incomeCategories: db.incomeCategories,
  debtSuppliers: db.debtSuppliers,
  categories: db.categories,
  product_costs: db.product_costs,
  stock_batches: db.stock_batches,
  stock_movements: db.stock_movements,
  suppliers: db.suppliers,
  supplier_payments: db.supplier_payments,
  supplier_credits: db.supplier_credits,
  purchase_orders: db.purchase_orders,
  direct_purchases: db.direct_purchases,
  invoices: db.invoices,
});

export class SyncEngine {
  private state: SyncState = INITIAL_SYNC_STATE;
  private listeners = new Set<(s: SyncState) => void>();
  private running: Promise<SyncState> | null = null;

  constructor(
    private readonly db: PosLocalDb,
    private readonly transport: SyncTransport,
    private readonly opts: { now?: () => Date; appVersion?: string; /** The UI language, sent with each heartbeat. */ lang?: () => string | undefined; /** True while the owner or a manager is acting: only then are the cost tables asked for. */ canHoldCosts?: () => boolean } = {}
  ) {}

  getState(): SyncState {
    return this.state;
  }

  subscribe(fn: (s: SyncState) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  private now(): Date {
    return this.opts.now?.() ?? new Date();
  }

  /** Re-read the queue size (call after `enqueue` so the pill updates at once). */
  async refreshPending(): Promise<void> {
    this.set({ pending: await pendingCount(this.db) });
  }

  /** One full round: heartbeat, push the queue, pull changes. Never throws; the result is the state. */
  syncOnce(): Promise<SyncState> {
    if (!this.running) {
      this.running = this.round().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async round(): Promise<SyncState> {
    try {
      const deviceId = await getDeviceId(this.db);
      await this.ratchetClock();
      const pending = await pendingCount(this.db);
      this.set({ pending, done: 0, total: pending, lastSyncAt: (await getMeta<string>(this.db, "lastSyncAt")) ?? null });

      const beat = await this.transport.beat({
        device_id: deviceId,
        pending,
        oldest_pending_at: await oldestPendingAt(this.db),
        app_version: this.opts.appVersion,
        lang: this.opts.lang?.(),
      });
      const heardAt = this.now();
      await setMeta(this.db, "lastContactAt", heardAt.toISOString());
      // Blink's clock minus this PC's: kept for the rescue file, so Blink can place records made on a wrong clock.
      const serverMs = Date.parse(beat.server_now);
      if (!Number.isNaN(serverMs)) {
        await setMeta(this.db, "clockSkewMs", serverMs - heardAt.getTime());
        const clamped = clampClockSeen((await getMeta<string>(this.db, "clockSeenAt")) ?? null, beat.server_now);
        if (clamped) await setMeta(this.db, "clockSeenAt", clamped);
      }
      // The hours saved on /settings/offline apply at once on this till (the form writes `limits` itself): the heartbeat must not put the
      // old ones back while that change is still waiting to be sent (they flipped back for one round).
      if (!(await limitsChangeWaiting(this.db))) await setMeta(this.db, "limits", beat.limits satisfies SyncLimits);
      await setMeta(this.db, "device", beat.device);
      this.set({ connectivity: "online", problem: null, device: { code: beat.device.code, name: beat.device.name } });

      // Calls the server applied in an earlier round whose page effects were never settled (the app closed, settling threw): do it now.
      await settlePendingApplied(this.db, () => this.now()).catch((e) => console.error("[sync] api.call settle (retry)", e));

      let done = 0;
      for (;;) {
        const waiting = await pendingOps(this.db, PUSH_BATCH);
        if (!waiting.length) break;
        // Marked as "being sent" in one transaction (a cancel cannot slip in between); an op cancelled since is left out.
        const ops = await markSending(this.db, waiting, () => this.now());
        if (!ops.length) continue;
        this.set({ phase: "pushing" });
        const { results, poisoned } = await sendBisecting(
          ops,
          async (part) =>
            (
              await this.transport.push({
                device_id: deviceId,
                device_now: this.now().toISOString(),
                ops: part.map((o) => ({ op_id: o.opId, seq: o.seq, kind: o.kind, occurred_at: o.occurredAt, payload: o.payload, staff_id: o.staffId ?? null, attempts: o.attempts, needs: capNeeds(o.needs ?? []) })),
              })
            ).results,
          isBadRequest
        );
        // An op the server cannot even read (HTTP 400 on its own) is refused for good, like a poisoned op: its local
        // effect is undone, it shows in the sync centre, and the queue goes on. Ops that needed it are refused by the
        // server (`depends_on_rejected`, the needed op is unknown to it).
        const res = { results: [...results, ...poisoned.map((o): WireResult => ({ op_id: o.opId, status: "rejected", duplicate: false, code: QUARANTINE_CODE, error: QUARANTINE_ERROR }))] };
        const { settled, rejected, reviewed, applied } = await applyResultsDetailed(this.db, res.results, () => this.now());
        done += settled;
        if (rejected.length) {
          // The server refused them for good: take their effect off this till, and tell the cashier.
          await undoRefused(this.db, rejected);
          this.set({ refusedTotal: this.state.refusedTotal + rejected.length });
        }
        if (reviewed.length) await undoReviewed(this.db, reviewed);
        // Generic API calls (`api.call`): bake the accepted ones into the stored page snapshots, mark the touched ones stale.
        if (applied.length || rejected.length) await settleApiCalls(this.db, applied, rejected, () => this.now()).catch((e) => console.error("[sync] api.call settle", e));
        await this.followMerges(applied);
        this.set({ done, pending: await pendingCount(this.db) });
        // Anything answered "retry" must wait for the next round, and so must everything after it.
        if (settled < ops.length) break;
      }

      // The server keeps answering "retry" for the oldest operation: that is a problem, not a wait.
      const head = (await pendingOps(this.db, 1))[0];
      const stuck = !!head && head.attempts >= STUCK_ATTEMPTS;

      this.set({ phase: "pulling" });
      let cursor = (await getMeta<string>(this.db, "cursor")) ?? null;
      // `needsResync` (set by a database upgrade or a clash the server settled on its own) = the same as the server
      // asking for a resync, except the stored copy stayed readable until now.
      const forced = !!(await getMeta<boolean>(this.db, NEEDS_RESYNC));
      const asked = forced ? null : await this.transport.pull(cursor);
      let first: PullResponse;
      if (!asked || asked.resync) {
        // The server asks for everything again (our cursor is too old or unknown). Fetch from scratch FIRST,
        // so a failed download leaves the old copy in place; then swap the delta tables in one transaction.
        cursor = null;
        first = await this.transport.pull(null);
        // A second resync in the same round would loop: report it instead.
        if (first.resync) throw new Error("the server asked for a second resync in one round");
        // Every later page too, BEFORE touching the stored copy: a failure on page 2 must leave the old copy and its cursor.
        const pages: PullResponse[] = [first];
        for (const [name, table] of Object.entries(first.tables)) {
          let after = table.next;
          while (after) {
            const page = await this.transport.pull(null, { table: name, after });
            pages.push(page);
            after = page.tables[name]?.next ?? null;
          }
        }
        first = mergePages(pages);
        await this.db.transaction("rw", this.db.tables, async () => {
          await this.db.products.clear();
          await this.db.customers.clear();
          await this.db.customerPayments.clear();
          await this.db.customerSales.clear();
          await this.db.customerRepairs.clear();
          await this.db.expenses.clear();
          await this.db.expenseCategories.clear();
          await this.db.income.clear();
          await this.db.incomeCategories.clear();
          await this.db.staff.clear();
          await this.db.categories.clear();
          await this.db.product_costs.clear();
          await this.db.stock_batches.clear();
          await this.db.stock_movements.clear();
          await this.db.suppliers.clear();
          await this.db.supplier_payments.clear();
          await this.db.supplier_credits.clear();
          await this.db.purchase_orders.clear();
          await this.db.direct_purchases.clear();
          await this.db.invoices.clear();
          await this.db.meta.delete("cursor");
          await this.db.meta.delete(COSTS_CURSOR_KEY);
          await this.db.meta.delete(NEEDS_RESYNC);
          await this.applyTablesIn(first, EVERYTHING);
        });
      } else {
        first = asked;
        await this.applyTables(first);
      }
      // Big tables come in pages; the cursor is saved only when every page is in, so a pull
      // interrupted half-way starts again from the same point.
      for (const [name, table] of Object.entries(first.tables)) {
        let after = table.next; // null for a resync: every page is already in
        while (after) {
          const page = await this.transport.pull(cursor, { table: name, after });
          await this.applyTables(page);
          after = page.tables[name]?.next ?? null;
        }
      }
      await setMeta(this.db, "cursor", first.cursor);
      // Owner / manager only: buy prices, batches and the stock history, asked for by name with their own cursor.
      if (this.opts.canHoldCosts?.()) await this.pullCosts();

      // Blink's own clock (from the heartbeat), so a PC clock set forward cannot stretch or fake "last synced". The PC clock
      // only stands in when the answer carried no usable time.
      const lastSyncAt = Number.isNaN(serverMs) ? (await this.ratchetClock()).toISOString() : new Date(serverMs).toISOString();
      await setMeta(this.db, "lastSyncAt", lastSyncAt);
      await pruneApplied(this.db);
      await pruneSales(this.db, this.now());
      this.set({ phase: "idle", lastSyncAt, pending: await pendingCount(this.db), ...(stuck ? { problem: "server" as const } : {}) });
    } catch (e) {
      const pending = await pendingCount(this.db).catch(() => this.state.pending);
      if (e instanceof TransportError && e.kind === "offline") {
        this.set({ phase: "idle", connectivity: "offline", pending });
      } else if (e instanceof TransportError) {
        this.set({ phase: "idle", connectivity: "online", problem: e.kind as SyncState["problem"], pending });
      } else {
        console.error("[sync]", e);
        this.set({ phase: "idle", problem: "server", pending });
      }
    }
    return this.state;
  }

  /** Keep the latest clock reading ever seen on this PC (it only moves forward). Returns the effective "now". */
  private async ratchetClock(): Promise<Date> {
    const now = this.now();
    const seen = (await getMeta<string>(this.db, "clockSeenAt")) ?? null;
    const next = nextClockSeen(seen, now);
    if (next) await setMeta(this.db, "clockSeenAt", next);
    return new Date(next ?? seen ?? now.toISOString());
  }

  private async applyTables(res: PullResponse): Promise<void> {
    await this.db.transaction("rw", this.db.tables, () => this.applyTablesIn(res));
  }

  /**
   * Writes the pulled rows and, in the same transaction, puts back the effect of operations still waiting on
   * the products and customers the pull just overwrote (the server's value does not include them yet).
   * `forceTouched` = treat these rows as all overwritten (a resync cleared the tables).
   */
  private async applyTablesIn(res: PullResponse, forceTouched?: Touched): Promise<void> {
    const tables = pullTables(this.db);
    const seen = new Map<string, Set<string> | "all">();
    const mergedCustomers: string[] = [];
    for (const [name, change] of Object.entries(res.tables)) {
      if (name === "id_aliases") {
        // A product made here was merged into an existing one: keep one row, under the real id.
        await this.applyAliases(change.rows as unknown as AliasRow[]);
        // Same for a customer: what pointed at the till's id moves to the survivor, whose row is then "touched" (re-applied once, below).
        mergedCustomers.push(...(await mergeCustomers(this.db, customerAliases(change.rows as unknown as AliasRow[]))));
        continue;
      }
      const table = tables[name];
      if (!table) continue;
      if (change.replace) await table.clear();
      if (change.rows.length) await table.bulkPut(change.rows);
      if (change.deleted.length) {
        await table.bulkDelete(change.deleted);
        if (name === "products") await dropProductData(this.db, change.deleted);
      }
      if ((TOUCH_TABLES as readonly string[]).includes(name)) {
        if (change.replace) seen.set(name, "all");
        else if (seen.get(name) !== "all") {
          const ids = (seen.get(name) as Set<string> | undefined) ?? new Set<string>();
          for (const r of change.rows) ids.add(String(r.id));
          seen.set(name, ids);
        }
      }
    }
    if (mergedCustomers.length && seen.get("customers") !== "all") seen.set("customers", new Set([...((seen.get("customers") as Set<string> | undefined) ?? []), ...mergedCustomers]));
    const touchedOf = (name: string): TouchedSet => seen.get(name) ?? new Set<string>();
    const touched: Touched = {
      products: touchedOf("products"),
      customers: touchedOf("customers"),
      customerPayments: touchedOf("customerPayments"),
      expenses: touchedOf("expenses"),
      income: touchedOf("income"),
      expenseCategories: touchedOf("expenseCategories"),
      incomeCategories: touchedOf("incomeCategories"),
      categories: touchedOf("categories"),
      product_costs: touchedOf("product_costs"),
      suppliers: touchedOf("suppliers"),
      supplier_payments: touchedOf("supplier_payments"),
      supplier_credits: touchedOf("supplier_credits"),
      purchase_orders: touchedOf("purchase_orders"),
      direct_purchases: touchedOf("direct_purchases"),
      invoices: touchedOf("invoices"),
    };
    // Whoever acts without cost access must not get cost rows back from a waiting operation's effect.
    const costs = this.opts.canHoldCosts ? this.opts.canHoldCosts() : true;
    await reapplyPending(this.db, { ...(forceTouched ?? touched), costs });
  }

  /**
   * A customer made here that the server merged into an existing one answers `customer.create` with the survivor's
   * id: move what points at the till's id, then show the waiting operations on the survivor (once: a later pull that
   * overwrites the survivor re-applies them from its own baseline).
   */
  private async followMerges(applied: { kind: string; payload: unknown; result?: unknown }[]): Promise<void> {
    // A product create that lost a concurrent create (or hit an existing barcode) answers with the winner's id: same path as an `id_aliases` row.
    const products: AliasRow[] = applied
      .filter((o) => o.kind === "product.create")
      .map((o) => ({ entity: "product", id: (o.payload as { product_id?: string } | null)?.product_id ?? "", server_id: (o.result as { product_id?: string } | null)?.product_id ?? "" }))
      .filter((a) => a.id && a.server_id && a.id !== a.server_id);
    const suppliers: AliasRow[] = applied
      .filter((o) => o.kind === "supplier.create")
      .map((o) => ({ entity: "supplier", id: (o.payload as { supplier_id?: string } | null)?.supplier_id ?? "", server_id: (o.result as { supplier_id?: string } | null)?.supplier_id ?? "" }))
      .filter((a) => a.id && a.server_id && a.id !== a.server_id);
    if (products.length || suppliers.length) await this.db.transaction("rw", this.db.tables, () => this.applyAliases([...products, ...suppliers]));
    const aliases = applied
      .filter((o) => o.kind === "customer.create")
      .map((o) => ({ id: (o.payload as { customer_id?: string } | null)?.customer_id ?? "", server_id: (o.result as { customer_id?: string } | null)?.customer_id ?? "" }))
      .filter((a) => a.id && a.server_id && a.id !== a.server_id);
    if (!aliases.length) return;
    await this.db.transaction("rw", this.db.tables, async () => {
      const survivors = await mergeCustomers(this.db, aliases);
      await reapplyPending(this.db, { products: new Set(), customers: new Set(survivors) });
    });
  }

  /** The till's own ids that the server merged into existing rows: re-key the local rows and the waiting operations. */
  private async applyAliases(rows: AliasRow[]): Promise<void> {
    const products = rows.filter((r) => r.entity === "product");
    const suppliers = rows.filter((r) => r.entity === "supplier");
    if (!products.length && !suppliers.length) return;
    const steps = planAliases(products, new Set((await this.db.products.toArray()).map((p) => p.id)));
    for (const s of steps) {
      const local = await this.db.products.get(s.from);
      if (local && s.action === "rekey") await this.db.products.put({ ...local, id: s.to });
      await this.db.products.delete(s.from);
      const cost = await this.db.product_costs.get(s.from);
      if (cost && s.action === "rekey" && !(await this.db.product_costs.get(s.to))) await this.db.product_costs.put({ ...cost, id: s.to });
      await this.db.product_costs.delete(s.from);
      await this.db.stock_batches.where("product_id").equals(s.from).modify({ product_id: s.to });
      await this.db.stock_movements.where("product_id").equals(s.from).modify({ product_id: s.to });
    }
    // A supplier made here was merged into an existing one: keep one row under the real id and move what points at it.
    for (const s of planAliases(suppliers, new Set((await this.db.suppliers.toArray()).map((x) => x.id)))) {
      const local = await this.db.suppliers.get(s.from);
      if (local && s.action === "rekey") await this.db.suppliers.put({ ...local, id: s.to });
      await this.db.suppliers.delete(s.from);
      await this.db.supplier_payments.where("supplier_id").equals(s.from).modify({ supplier_id: s.to });
      await this.db.supplier_credits.where("supplier_id").equals(s.from).modify({ supplier_id: s.to });
      await this.db.purchase_orders.where("supplier_id").equals(s.from).modify({ supplier_id: s.to });
    }
    const maps = { product: aliasMap(products, "product"), supplier: aliasMap(suppliers, "supplier") };
    for (const op of await this.db.outbox.where("status").equals("pending").toArray()) {
      const payload = aliasSalePayload(op.kind, aliasSupplierPayload(op.kind, aliasPayload(op.kind, op.payload, maps.product), maps), maps.product);
      const undo = aliasPlan(op.undo, maps);
      if (payload !== op.payload || undo !== op.undo) await this.db.outbox.update(op.opId, { payload, undo });
      // The saved effect (rebuilt after every pull) and the till's own sale row name the same ids.
      const fx = (await this.db.meta.get(fxKey(op.opId)))?.value as Fx | undefined;
      const effect = fx ? aliasPlan(fx.effect, maps) : undefined;
      if (fx && effect !== fx.effect) await this.db.meta.put({ key: fxKey(op.opId), value: { ...fx, effect } });
      if (op.kind === "sale.create" || op.kind === "sale.cancel") {
        const saleId = op.kind === "sale.create" ? op.opId : (op.payload as { sale_id?: string } | null)?.sale_id;
        const sale = saleId ? await this.db.sales.get(saleId) : undefined;
        const fixed = sale ? aliasSaleChanges(sale, maps.product) : undefined;
        if (sale && fixed !== sale) await this.db.sales.put(fixed!);
      }
    }
  }

  /** The restricted tables, one at a time, each by pages; the cursor is saved only when all are in. */
  private async pullCosts(): Promise<void> {
    const since = (await getMeta<string>(this.db, COSTS_CURSOR_KEY)) ?? null;
    let next: string | null = null;
    for (const name of COST_TABLES) {
      let after: string | null = ZERO_ID;
      while (after) {
        const res = await this.transport.pull(since, { table: name, after });
        // The acting role may have changed to one without cost access while the page was downloading: stop, wipe, no cursor.
        if (!this.opts.canHoldCosts?.()) {
          await clearCosts(this.db);
          return;
        }
        next ??= res.cursor;
        await this.applyTables(res);
        after = res.tables[name]?.next ?? null;
      }
    }
    if (next) await setMeta(this.db, COSTS_CURSOR_KEY, next);
  }
}

/** One response out of several pages of the same download (rows and deletions joined; `next` is null). */
export function mergePages(pages: PullResponse[]): PullResponse {
  const [head, ...rest] = pages;
  const tables: PullResponse["tables"] = {};
  for (const [name, t] of Object.entries(head.tables)) tables[name] = { ...t, rows: [...t.rows], deleted: [...t.deleted], next: null };
  for (const page of rest) {
    for (const [name, t] of Object.entries(page.tables)) {
      const into = (tables[name] ??= { rows: [], deleted: [], next: null, replace: false });
      into.rows.push(...t.rows);
      into.deleted.push(...t.deleted);
    }
  }
  return { ...head, tables };
}

const BACKOFF_MS = [2_000, 5_000, 15_000, 60_000, 300_000];

/** While Blink is unreachable: retry every 15 s for the first 5 minutes, then every 60 s. */
export const OFFLINE_FAST_RETRY_MS = 15_000;
export const OFFLINE_FAST_WINDOW_MS = 300_000;
export const OFFLINE_SLOW_RETRY_MS = 60_000;

/** How long to wait before the next round. `failures` = rounds in a row that could not reach Blink. */
export function nextDelay(state: Pick<SyncState, "connectivity" | "pending" | "problem">, failures: number, offlineForMs = 0): number {
  // Auth / locked / retired / server problems back off long; being unreachable never does.
  if (state.problem) return BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1];
  if (state.connectivity === "offline") return offlineForMs < OFFLINE_FAST_WINDOW_MS ? OFFLINE_FAST_RETRY_MS : OFFLINE_SLOW_RETRY_MS;
  return state.pending > 0 ? 30_000 : 120_000;
}

/** Retry the lock this soon when another round holds it. */
export const LOCK_BUSY_RETRY_MS = 5_000;
/** A pending operation the server answered "retry" this many times is a problem, not a wait. */
export const STUCK_ATTEMPTS = 5;

type LockLike = { request(name: string, options: { ifAvailable: boolean }, cb: (lock: unknown) => Promise<unknown>): Promise<unknown> };
type Listenable = { addEventListener(type: string, fn: () => void): void; removeEventListener(type: string, fn: () => void): void };

/** What the loop touches in the browser; tests pass fakes. */
export interface SyncLoopEnv {
  locks?: LockLike;
  win?: Listenable;
  doc?: Listenable & { visibilityState?: string };
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

function browserEnv(): SyncLoopEnv {
  return {
    locks: typeof navigator !== "undefined" ? (navigator.locks as unknown as LockLike | undefined) : undefined,
    win: typeof window !== "undefined" ? window : undefined,
    doc: typeof document !== "undefined" ? document : undefined,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
}

/**
 * One timer-loop step under the Web Lock. `busy` = the lock is held elsewhere (another tab, or this
 * tab's own round); then the pending count is refreshed and nothing was synced.
 * If the lock API itself fails, sync directly rather than not at all.
 */
export async function runLocked(engine: SyncEngine, lockName: string, locks: LockLike | undefined): Promise<{ state: SyncState; busy: boolean }> {
  if (!locks) return { state: await engine.syncOnce(), busy: false };
  let acquired = false;
  try {
    const state = (await locks.request(lockName, { ifAvailable: true }, async (lock) => {
      if (!lock) return null;
      acquired = true;
      return engine.syncOnce();
    })) as SyncState | null;
    if (state) return { state, busy: false };
  } catch (e) {
    // The lock request itself failed (e.g. SecurityError). A failure after we got the lock cannot happen: syncOnce never throws.
    if (acquired) throw e;
    return { state: await engine.syncOnce(), busy: false };
  }
  await engine.refreshPending().catch(() => undefined);
  return { state: engine.getState(), busy: true };
}

/** Delay before the next step: short when the lock was busy, else by sync state. */
export function loopDelay(result: { state: SyncState; busy: boolean }, failures: number, offlineForMs = 0): number {
  return result.busy ? LOCK_BUSY_RETRY_MS : nextDelay(result.state, failures, offlineForMs);
}

/**
 * Keeps a till syncing while the app is open. Returns `stop`.
 * Only one tab per store syncs at a time (Web Locks), so two POS windows never send the same queue.
 */
export function startSyncLoop(engine: SyncEngine, lockName: string, env: SyncLoopEnv = browserEnv()): { stop(): void; kick(): void } {
  let timer: unknown;
  let stopped = false;
  let failures = 0;
  let offlineSince: number | null = null;

  const run = async () => {
    if (stopped) return;
    env.clearTimeout(timer);
    let delay: number;
    try {
      const result = await runLocked(engine, lockName, env.locks);
      if (!result.busy) {
        failures = result.state.connectivity === "offline" || result.state.problem ? failures + 1 : 0;
        if (result.state.connectivity === "offline") offlineSince ??= Date.now();
        else offlineSince = null;
      }
      delay = loopDelay(result, failures, offlineSince === null ? 0 : Date.now() - offlineSince);
    } catch (e) {
      console.error("[sync loop]", e);
      failures += 1;
      offlineSince ??= Date.now();
      delay = nextDelay({ connectivity: "offline", pending: 0, problem: null }, failures, Date.now() - offlineSince);
    }
    if (!stopped) {
      env.clearTimeout(timer);
      timer = env.setTimeout(run, delay);
    }
  };

  const kick = () => {
    failures = 0;
    void run();
  };
  const onVisible = () => {
    if (env.doc?.visibilityState === "visible") kick();
  };
  env.win?.addEventListener("online", kick);
  env.win?.addEventListener("focus", kick);
  env.doc?.addEventListener("visibilitychange", onVisible);
  void run();

  return {
    kick,
    stop() {
      stopped = true;
      env.clearTimeout(timer);
      env.win?.removeEventListener("online", kick);
      env.win?.removeEventListener("focus", kick);
      env.doc?.removeEventListener("visibilitychange", onVisible);
    },
  };
}
