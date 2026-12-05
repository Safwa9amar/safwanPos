import Dexie, { type Table } from "dexie";

import type { LocalCustomer, LocalPack, LocalProduct, LocalSale, LocalSettings, LocalStaff, OutboxOp } from "@/lib/offline/types";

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
  }
}

/** Meta keys: deviceId, seq, cursor, lastContactAt, lastSyncAt, limits, device, receiptSeq (this till's receipt counter). */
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
