import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import { recordSale, type RecordSaleInput } from "@/lib/offline/record-sale";

let n = 0;
let db: PosLocalDb;
beforeEach(async () => {
  db = new PosLocalDb(`record-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.settings.put({ id: db.storeId, name: "Sinta", logo: null, phone: "0550", pos_settings: { invoice_footer: "Thanks" } });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u" });
});

const input = (over: Partial<RecordSaleInput> = {}): RecordSaleInput => ({
  items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }],
  paymentType: "CASH",
  customer: null,
  cashier: { id: null, name: "hamza" },
  now: new Date("2026-12-06T10:00:00.000Z"),
  ...over,
});

describe("recordSale", () => {
  it("saves the sale, queues it under the same id and numbers it from this till's counter", async () => {
    const a = await recordSale(db, input());
    const b = await recordSale(db, input());
    expect([a.sale.receiptNo, b.sale.receiptNo]).toEqual(["2-000001", "2-000002"]);
    expect(await getMeta<number>(db, "receiptSeq")).toBe(2);
    const ops = await pendingOps(db);
    expect(ops.map((o) => [o.kind, o.opId])).toEqual([["sale.create", a.sale.id], ["sale.create", b.sale.id]]);
    expect((await db.sales.get(a.sale.id))?.receiptNo).toBe("2-000001");
    expect(a.sale.user.companyProfile).toMatchObject({ name: "Sinta", phone: "0550", invoiceFooter: "Thanks" });
  });

  it("shows the effect at once: stock goes down, a credit customer owes more", async () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
    await recordSale(db, input({ paymentType: "CREDIT", customer, amountPaid: 20 }));
    expect((await db.products.get("p1"))?.stock).toBe(6);
    expect((await db.customers.get("c1"))?.balance).toBe(300);
  });

  it("keeps what a cancel would have to undo", async () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
    const { sale } = await recordSale(db, input({ paymentType: "CREDIT", customer, amountPaid: 20 }));
    expect(await db.sales.get(sale.id)).toMatchObject({ stockChanges: [{ productId: "p1", delta: -2 }], debt: 200, cancellation: null });
  });

  it("records who was at the till", async () => {
    await recordSale(db, input({ cashier: { id: "staff-a", name: "Amine" } }));
    expect((await pendingOps(db))[0].staffId).toBe("staff-a");
  });

  it("refuses when the till was never registered, and leaves nothing behind", async () => {
    await db.meta.delete("device");
    await expect(recordSale(db, input())).rejects.toThrow("till_not_registered");
    expect(await db.sales.count()).toBe(0);
    expect(await pendingOps(db)).toEqual([]);
    expect(await getMeta<number>(db, "receiptSeq")).toBeUndefined();
  });

  it("does not burn a receipt number when the sale cannot be built", async () => {
    await expect(recordSale(db, input({ items: [] }))).rejects.toThrow("empty_cart");
    expect(await getMeta<number>(db, "receiptSeq")).toBeUndefined();
  });
});
