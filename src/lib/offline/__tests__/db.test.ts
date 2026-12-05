import "fake-indexeddb/auto";

import Dexie from "dexie";
import { describe, expect, it } from "vitest";

import { PosLocalDb, getDeviceId, getMeta, setMeta } from "@/lib/offline/db";

describe("local db", () => {
  it("keeps one database per store", async () => {
    const a = new PosLocalDb("store-a");
    const b = new PosLocalDb("store-b");
    await setMeta(a, "cursor", "2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(a, "cursor")).toBe("2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(b, "cursor")).toBeUndefined();
    a.close();
    b.close();
  });

  it("creates the device id once and keeps it", async () => {
    const db = new PosLocalDb("store-c");
    const first = await getDeviceId(db);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getDeviceId(db)).toBe(first);
    db.close();
    const reopened = new PosLocalDb("store-c");
    expect(await getDeviceId(reopened)).toBe(first);
    reopened.close();
  });
});

describe("database version 3", () => {
  it("forgets the pull cursor when it upgrades, so the wider rows and new tables are fetched; the queue stays", async () => {
    const old = new Dexie("blink-pos:upgrade-v3");
    old.version(1).stores({ outbox: "opId, seq, status, [status+seq]", meta: "key", staff: "id", settings: "id" });
    old.version(2).stores({ products: "id, *barcodes", customers: "id", packs: "id", sales: "id, saleDate" });
    await old.table("meta").put({ key: "cursor", value: "2026-12-06T10:00:00.000Z" });
    await old.table("meta").put({ key: "seq", value: 7 });
    old.close();

    const db = new PosLocalDb("upgrade-v3");
    expect(await getMeta(db, "cursor")).toBeUndefined();
    expect(await getMeta<number>(db, "seq")).toBe(7);
    expect(await db.customerPayments.count()).toBe(0);
    expect(await db.expenses.count()).toBe(0);
  });
});

describe("database version 4", () => {
  it("has the stage 3A tables", async () => {
    const db = new PosLocalDb("v4-fresh");
    await db.open();
    expect(["categories", "product_costs", "stock_batches", "stock_movements"].every((t) => db.tables.some((x) => x.name === t))).toBe(true);
    db.close();
  });
  it("forgets the pull cursor when it upgrades from version 3 and keeps the queue and the products", async () => {
    const old = new Dexie("blink-pos:v4-old");
    old.version(1).stores({ outbox: "opId, seq, status, [status+seq]", meta: "key", staff: "id", settings: "id" });
    old.version(2).stores({ products: "id, *barcodes", customers: "id", packs: "id", sales: "id, saleDate" });
    old
      .version(3)
      .stores({ customerPayments: "id, customer_id", customerSales: "id, customer_id", customerRepairs: "id, customer_id", expenses: "id, expense_date", expenseCategories: "id", income: "id, entry_date", incomeCategories: "id", debtSuppliers: "id" });
    await old.table("meta").put({ key: "cursor", value: "2026-12-06T10:00:00.000Z" });
    await old.table("meta").put({ key: "seq", value: 3 });
    await old.table("products").put({ id: "p1", title: "Milk", barcodes: ["1"] });
    old.close();

    const db = new PosLocalDb("v4-old");
    expect(await getMeta(db, "cursor")).toBeUndefined();
    expect(await getMeta<number>(db, "seq")).toBe(3);
    expect((await db.products.where("category").equals("").count())).toBeGreaterThanOrEqual(0);
    expect((await db.products.get("p1"))?.title).toBe("Milk");
    db.close();
  });
});
