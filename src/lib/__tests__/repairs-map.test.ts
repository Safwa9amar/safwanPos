import { describe, expect, it } from "vitest";

import { camelize, toDetail, toListItem, toPurchaseList } from "../blink/types/repairs";

const job = {
  id: "j1",
  ticket_number: 7,
  customer_name: "Ali",
  customer_phone: "0661",
  customer_id: "c1",
  device_model: "iPhone",
  status: "READY",
  labor_cost: 1000,
  discount: 0,
  credit_amount: 0,
  warranty_days: 30,
  paid_amount: 500,
  ready_at: "2026-09-02T10:00:00.000Z",
  collected_at: null,
  created_at: "2026-09-01T10:00:00.000Z",
  updated_at: "2026-09-02T10:00:00.000Z",
};

describe("camelize", () => {
  it("renames keys and turns *_at / *_date strings into Dates", () => {
    const out = camelize<{ dueDate: Date; deviceModel: string; nested: { createdAt: Date }[] }>({
      due_date: "2026-09-01T00:00:00.000Z",
      device_model: "x",
      nested: [{ created_at: "2026-09-01T00:00:00.000Z" }],
    });
    expect(out.dueDate).toBeInstanceOf(Date);
    expect(out.deviceModel).toBe("x");
    expect(out.nested[0].createdAt).toBeInstanceOf(Date);
  });
});

describe("toListItem", () => {
  it("computes totals from parts and upper-cased payments", () => {
    const item = toListItem({
      ...job,
      parts: [{ quantity: 2, unit_cost: 100, unit_price: 250 }],
      payments: [{ kind: "deposit", amount: 500 }],
    });
    expect(item.totals).toMatchObject({ total: 1500, paid: 500, balanceDue: 1000 });
    expect(item.payments[0].kind).toBe("DEPOSIT");
    expect(item.readyAt).toBeInstanceOf(Date);
  });
});

describe("toDetail", () => {
  it("maps names, sources and payments to the shapes the screens use", () => {
    const d = toDetail({
      ...job,
      passcode: "1234",
      customer: { id: "c1", name: "Ali", phone: "0661", balance: 0, credit_limit: null },
      events: [{ id: "e1", job_id: "j1", status: "RECEIVED", note: null, created_at: "2026-09-01T10:00:00.000Z", by_name: "Sam" }],
      parts: [
        {
          id: "p1", job_id: "j1", description: "LCD", quantity: 1, unit_cost: 100, unit_price: 300,
          product_id: null, purchase_item_id: "i1", created_at: "2026-09-01T11:00:00.000Z",
          source_purchase: { purchase_id: "pu1", receipt_number: "R1", supplier_name: "Shop" },
        },
      ],
      payments: [{ id: "y1", job_id: "j1", kind: "refund", amount: 50, method: "cash", created_at: "2026-09-02T00:00:00.000Z", cashier_name: null }],
      warranty_of: null,
      warranty_returns: [],
    });
    expect(d.events[0].by).toEqual({ name: "Sam" });
    expect(d.parts[0].purchaseItem?.purchase.supplier.name).toBe("Shop");
    expect(d.payments[0]).toMatchObject({ kind: "REFUND", method: "CASH", cashier: null });
    expect(d.totals.paid).toBe(-50);
  });
});

describe("toPurchaseList", () => {
  it("builds the receipt-image flag and the creator", () => {
    const list = toPurchaseList({
      purchases: [
        { id: "pu1", purchase_date: "2026-09-01T00:00:00.000Z", has_image: true, created_by_name: "Sam", items: [], supplier: { id: "s", name: "S", balance: 0 } },
      ],
      stores: [],
      open_jobs: [{ id: "j", ticket_number: 1, device_model: "x", customer_name: "y" }],
    });
    expect(list.purchases[0].receiptImage).toEqual({ id: "pu1" });
    expect(list.purchases[0].createdBy).toEqual({ name: "Sam" });
    expect(list.openJobs[0].ticketNumber).toBe(1);
  });
});
