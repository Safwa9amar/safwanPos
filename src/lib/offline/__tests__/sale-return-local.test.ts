import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { applyReturnPatch, toReturnedFields, type SaleReturnPatch } from "@/lib/blink/sale-returns";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { recordSale } from "@/lib/offline/record-sale";
import { patchLocalSaleReturn, withReturnPatch } from "@/lib/offline/sale-return-local";
import { localSaleToRow, mergeSalesRows, packSales, unpackSales } from "@/lib/offline/sales-history-local";
import type { SaleHistoryRow } from "@/components/reports/sale-history-types";

let n = 0;
let db: PosLocalDb;
let saleId: string;
beforeEach(async () => {
  db = new PosLocalDb(`ret-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  saleId = (await recordSale(db, { items: [{ productId: "p1", name: "Milk", price: 110, quantity: 3, stock: 8, unit: "EACH" }], paymentType: "CASH", customer: null, amountPaid: 330, cashier: { id: "a", name: "Amine" } })).sale.id;
});

const patch: SaleReturnPatch = { returnedAmount: 220, returns: [], itemQty: { "srv-1": 2 } };
const rowItems = [{ id: "srv-1", productId: "p1" }];
const window = { from: new Date("2000-01-01"), to: new Date("2100-01-01") };

describe("local copy of a returned sale", () => {
  it("is patched from the server's answer", async () => {
    expect(await patchLocalSaleReturn(db, saleId, rowItems, patch)).toBe(true);
    const s = await db.sales.get(saleId);
    expect(s?.returnedAmount).toBe(220);
    expect(s?.items[0].returnedQuantity).toBe(2);
  });
  it("says false when the sale is only on the server", async () => {
    expect(await patchLocalSaleReturn(db, "nope", rowItems, patch)).toBe(false);
  });
  it("never lowers what it already shows", async () => {
    const s = (await db.sales.get(saleId))!;
    const once = withReturnPatch(s, rowItems, patch);
    expect(withReturnPatch(once, rowItems, { ...patch, returnedAmount: 100 })).toBe(once);
  });
  it("shows on the history row, and on a server row saved before the return", async () => {
    await patchLocalSaleReturn(db, saleId, rowItems, patch);
    const mine = (await db.sales.get(saleId))!;
    expect(localSaleToRow(mine).returnedAmount).toBe(220);
    const stale: SaleHistoryRow = { ...localSaleToRow({ ...mine, returnedAmount: 0, returns: [], items: mine.items.map((i) => ({ ...i, returnedQuantity: 0 })) }), items: [{ id: "srv-1", productId: "p1", quantity: 3, price: 110, discount: 0, product: { name: "Milk", unit: "EACH" } }] };
    const { rows } = mergeSalesRows([stale], [mine], window);
    expect(rows[0].returnedAmount).toBe(220);
    expect(rows[0].items[0].returnedQuantity).toBe(2);
  });
});

describe("history rows", () => {
  it("apply a patch by server item id, never lowering", () => {
    const row: Pick<SaleHistoryRow, "returnedAmount" | "items"> = { returnedAmount: 0, items: [{ id: "srv-1", productId: "p1", quantity: 3, price: 110, discount: 0, product: { name: "Milk", unit: "EACH" } }] };
    const out = applyReturnPatch(row, patch);
    expect(out.returnedAmount).toBe(220);
    expect(out.items[0].returnedQuantity).toBe(2);
    expect(applyReturnPatch(out, { ...patch, returnedAmount: 50 })).toBe(out);
    expect(applyReturnPatch(row, undefined)).toBe(row);
  });
  it("tolerate a server without the columns", () => {
    expect(toReturnedFields({})).toEqual({ returnedAmount: 0, returns: [] });
  });
  it("survive the saved (JSON) copy", () => {
    const row: SaleHistoryRow = {
      id: "s", receiptNo: "R", saleDate: new Date("2026-12-01T10:00:00Z"), totalAmount: 100, discount: 0, paymentType: "CASH", amountPaid: 100, dueDate: null, customerId: null, cancellation: null,
      returnedAmount: 40,
      returns: [{ id: "r1", createdAt: new Date("2026-12-02T10:00:00Z"), staffName: "Salim", reason: "damaged", note: null, restock: false, lines: [], amount: 40, refundCash: 40, refundCredit: 0 }],
      items: [{ id: "i1", productId: "p1", quantity: 2, price: 50, discount: 0, product: { name: "Milk", unit: "EACH" }, returnedQuantity: 1 }],
      customer: null, cashier: null, user: { name: "Shop", companyProfile: { name: "Shop", logoUrl: null, phone: null, address: null, email: null, website: null, taxId1Label: null, taxId1Value: null, taxId2Label: null, taxId2Value: null, invoiceTitle: null, invoiceFooter: null } },
    };
    const back = unpackSales(JSON.parse(JSON.stringify(packSales([row], new Date(0), new Date()))))[0];
    expect(back.returnedAmount).toBe(40);
    expect(back.returns?.[0].createdAt).toEqual(new Date("2026-12-02T10:00:00Z"));
    expect(back.items[0].returnedQuantity).toBe(1);
  });
});
