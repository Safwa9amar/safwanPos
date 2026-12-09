import Dexie, { type Table } from "dexie";

import type {
  LocalBatch,
  LocalCategory,
  LocalCustomer,
  LocalCustomerPayment,
  LocalCustomerRepair,
  LocalCustomerSale,
  LocalDebtSupplier,
  LocalExpense,
  LocalFinanceCategory,
  LocalIncome,
  LocalMovement,
  LocalPack,
  LocalProduct,
  LocalProductCost,
  LocalSale,
  LocalSettings,
  LocalStaff,
  OutboxOp,
} from "@/lib/offline/types";
import type { LocalInvoice } from "@/lib/invoice/types";
import type { SnapshotRow } from "@/lib/offline/snapshot-types";
import type { LocalDirectPurchase, LocalPurchaseOrder, LocalSupplier, LocalSupplierCredit, LocalSupplierPayment } from "@/lib/offline/supplier-types";

/** Meta flag: the next successful sync round downloads everything again, then swaps it in (like a server `resync`). */
export const NEEDS_RESYNC = "needsResync";

interface MetaRow {
  key: string;
  value: unknown;
}

/**
 * The till's local copy of ONE store (IndexedDB). A different store = a different database,
 * so switching store can never mix two shops' queues.
 *
 * Changing the schema: add `this.version(n + 1).stores({...})` below; never edit an old version.
 */
export class PosLocalDb extends Dexie {
  outbox!: Table<OutboxOp, string>;
  meta!: Table<MetaRow, string>;
  staff!: Table<LocalStaff, string>;
  settings!: Table<LocalSettings, string>;
  products!: Table<LocalProduct, string>;
  customers!: Table<LocalCustomer, string>;
  packs!: Table<LocalPack, string>;
  sales!: Table<LocalSale, string>;
  customerPayments!: Table<LocalCustomerPayment, string>;
  customerSales!: Table<LocalCustomerSale, string>;
  customerRepairs!: Table<LocalCustomerRepair, string>;
  expenses!: Table<LocalExpense, string>;
  expenseCategories!: Table<LocalFinanceCategory, string>;
  income!: Table<LocalIncome, string>;
  incomeCategories!: Table<LocalFinanceCategory, string>;
  debtSuppliers!: Table<LocalDebtSupplier, string>;
  categories!: Table<LocalCategory, string>;
  /** Owner / manager only: cleared from this PC when a cashier or repair member acts (see costs.ts). */
  product_costs!: Table<LocalProductCost, string>;
  stock_batches!: Table<LocalBatch, string>;
  stock_movements!: Table<LocalMovement, string>;
  /** Stage 3B: suppliers, what the shop paid them, their credit adjustments (read only here), purchase orders and direct purchases. */
  suppliers!: Table<LocalSupplier, string>;
  supplier_payments!: Table<LocalSupplierPayment, string>;
  supplier_credits!: Table<LocalSupplierCredit, string>;
  purchase_orders!: Table<LocalPurchaseOrder, string>;
  direct_purchases!: Table<LocalDirectPurchase, string>;
  /** Every read page's last answer (see snapshots.ts): `useSnapshot` stores it online and serves it offline. Role-scrubbed. */
  snapshots!: Table<SnapshotRow, string>;
  /** Invoices (factures): one per sale at most. Pulled rows, plus the ones made on this till that wait to be sent. */
  invoices!: Table<LocalInvoice, string>;

  constructor(readonly storeId: string) {
    super(`blink-pos:${storeId}`);
    this.version(1).stores({
      outbox: "opId, seq, status, [status+seq]",
      meta: "key",
      staff: "id",
      settings: "id",
    });
    // Stage 1A: the till's copy of the catalog and customers, and the sales it made.
    this.version(2).stores({
      products: "id, *barcodes",
      customers: "id",
      packs: "id",
      sales: "id, saleDate",
    });
    // Stage 2: daily money (new tables; the queue is not touched).
    this.version(3).stores({
      customerPayments: "id, customer_id",
      customerSales: "id, customer_id",
      customerRepairs: "id, customer_id",
      expenses: "id, expense_date",
      expenseCategories: "id",
      income: "id, entry_date",
      incomeCategories: "id",
      debtSuppliers: "id",
    });

    // Stage 3A: categories and the owner / manager-only cost tables.
    this.version(4).stores({
      products: "id, *barcodes, category",
      categories: "id",
      product_costs: "id",
      stock_batches: "id, product_id",
      stock_movements: "id, product_id, created_at",
    });

    // Indexes for the customer screens (sales by customer, customer by email), and the one upgrade step for
    // everything since version 2: rows pulled before lack the wider fields, so ask for a full download. The
    // pull cursor is NOT deleted: the stored copy stays readable (and "ready") until the engine's next
    // successful round has downloaded everything and swapped it in (`needsResync`, see engine.ts).
    this.version(5)
      .stores({
        customers: "id, email",
        sales: "id, saleDate, customerId",
      })
      .upgrade((tx) => tx.table("meta").put({ key: NEEDS_RESYNC, value: true }));

    // Stage 3B: suppliers and purchases. The new tables start empty, so ask for a full download (as above).
    this.version(6)
      .stores({
        suppliers: "id",
        supplier_payments: "id, supplier_id",
        supplier_credits: "id, supplier_id",
        purchase_orders: "id, supplier_id",
        direct_purchases: "id",
      })
      .upgrade((tx) => tx.table("meta").put({ key: NEEDS_RESYNC, value: true }));

    // An index on the kind, so `enqueue` can find the waiting operations that create ids without reading the whole queue.
    this.version(7).stores({ outbox: "opId, seq, status, [status+seq], kind" });

    // Snapshots: the last server answer of each read page, so it opens with no internet. New table; nothing else is touched
    // (no resync needed: snapshots are filled by the pages themselves, online).
    this.version(8).stores({ snapshots: "key, savedAt, bytes" });

    // Cartons and price levels: a multi-entry index on the carton codes (the scan and the duplicate-code check look them up).
    // Rows pulled before lack the fields (read as none), so ask for a full download (the stored copy stays readable meanwhile).
    this.version(9)
      .stores({ products: "id, *barcodes, *pack_barcodes, category" })
      .upgrade((tx) => tx.table("meta").put({ key: NEEDS_RESYNC, value: true }));

    // Invoices (factures). The table starts empty, so ask for a full download (the stored copy stays readable meanwhile), as version 9 does.
    this.version(10)
      .stores({ invoices: "id, sale_id, number, issued_at, updated_at" })
      .upgrade((tx) => tx.table("meta").put({ key: NEEDS_RESYNC, value: true }));

    // A newer copy of the app (another tab, after an update) needs to upgrade the database: this old tab must let go
    // and reload into the new code instead of sitting broken. If OUR open is held up by an old tab, say so (it reloads itself).
    this.on("versionchange", () => {
      releaseForUpgrade(this);
      return false;
    });
    this.on("blocked", () => {
      if (typeof window !== "undefined") window.dispatchEvent(new Event(DB_BLOCKED_EVENT));
    });
  }
}

/** Fired on `window` when another, older tab is holding this database back from upgrading (it reloads by itself). */
export const DB_BLOCKED_EVENT = "blink-pos:db-blocked";

/** Closes the database and reloads the page so it runs the newer code. `reload` is injectable for tests. */
export function releaseForUpgrade(db: { close(): void }, reload: () => void = () => typeof window !== "undefined" && window.location.reload()): void {
  db.close();
  reload();
}

/** Meta keys: deviceId, seq, cursor, needsResync, lastContactAt, lastSyncAt, limits, device, receiptSeq (this till's receipt counter), invoiceSeq:<year> (this till's invoice counter for that year; only moves forward), costsCursor (pull cursor of the owner/manager cost tables). */
export async function getMeta<T>(db: PosLocalDb, key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function setMeta(db: PosLocalDb, key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

/** This till's id for this store: created on first use, then kept for the life of the local database. */
export async function getDeviceId(db: PosLocalDb): Promise<string> {
  return db.transaction("rw", db.meta, async () => {
    const existing = await getMeta<string>(db, "deviceId");
    if (existing) return existing;
    const id = crypto.randomUUID();
    await setMeta(db, "deviceId", id);
    return id;
  });
}