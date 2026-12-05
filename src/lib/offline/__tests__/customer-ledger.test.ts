import { describe, expect, it } from "vitest";

import { buildCustomerDetail, buildDebtsOverview, buildStatement, buildStatementDto } from "@/lib/offline/customer-ledger";
import type { LocalCustomer, LocalCustomerPayment, LocalCustomerRepair, LocalCustomerSale } from "@/lib/offline/types";
import type { LocalSale } from "@/lib/offline/types";

const customer: LocalCustomer = {
  id: "c1", name: "Karim", phone: "0550123456", email: null, address: null, balance: 100, credit_limit: 300,
  last_reminded_at: null, blink_user_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
};
const sale = (over: Partial<LocalCustomerSale> = {}): LocalCustomerSale => ({
  id: "s1", customer_id: "c1", receipt_no: "1-000001", sale_date: "2026-10-27T10:00:00.000Z", payment_type: "credit", total_amount: 100, discount: 0,
  amount_paid: 0, due_date: null, cancelled_at: null, updated_at: "u",
  items: [{ id: "i1", product_title: "Rice", unit: "kg", quantity: 2, price: 50, discount: 0 }], ...over,
});
const payment = (over: Partial<LocalCustomerPayment> = {}): LocalCustomerPayment => ({
  id: "p1", customer_id: "c1", amount: 40, payment_date: "2026-11-01T10:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null,
  recorded_by: "Amine", voided_by: null, updated_at: "u", ...over,
});

describe("buildStatement (same vectors as blink-server src/lib/pos-customers.test.ts)", () => {
  const entries = [
    { id: "1", kind: "sale" as const, date: "2026-05-01T00:00:00Z", amount: 100, ref: "A1" },
    { id: "2", kind: "payment" as const, date: "2026-05-10T00:00:00Z", amount: -30, ref: null },
    { id: "3", kind: "sale" as const, date: "2026-06-01T00:00:00Z", amount: 50, ref: "B2" },
  ];
  it("folds unexplained debt into the opening balance and reconciles with the stored balance", () => {
    const s = buildStatement(entries, 140);
    expect([s.opening_balance, s.closing_balance, s.total_charges, s.total_credits]).toEqual([20, 140, 150, 30]);
  });
  it("honours a date range", () => {
    const s = buildStatement(entries, 120, "2026-05-05T00:00:00Z", "2026-05-31T00:00:00Z");
    expect(s.opening_balance).toBe(100);
    expect(s.lines).toHaveLength(1);
    expect(s.closing_balance).toBe(70);
  });
});

describe("buildStatementDto", () => {
  it("lists the unpaid part of credit sales, repairs left on account and live payments, like the server route", () => {
    const repair: LocalCustomerRepair = { id: "r1", customer_id: "c1", ticket_number: 7, device_model: "A12", status: "COLLECTED", final_cost: 50, credit_amount: 20, collected_at: "2026-11-10T10:00:00.000Z", due_date: null, created_at: "c", updated_at: "u" };
    const dto = buildStatementDto({
      customer: { ...customer, balance: 80 },
      payments: [payment(), payment({ id: "p2", amount: 999, voided_at: "2026-11-02T00:00:00.000Z" })],
      sales: [sale({ amount_paid: 10 }), sale({ id: "s2", payment_type: "cash", receipt_no: "1-000002" }), sale({ id: "s3", cancelled_at: "2026-11-03T00:00:00.000Z" })],
      localSales: [],
      repairs: [repair],
      settings: { id: "st", name: "Sinta", logo: null, phone: "0550", pos_settings: { address: "Oran" } },
    });
    expect(dto.lines.map((l) => [l.kind, l.amount])).toEqual([["sale", 90], ["payment", -40], ["repair", 20]]);
    expect(dto.opening_balance).toBe(10);
    expect(dto.closing_balance).toBe(80);
    expect(dto.shop).toMatchObject({ name: "Sinta", address: "Oran", phone: "0550" });
  });
});

describe("buildCustomerDetail", () => {
  it("shows server rows and the sales made on this till that the server has not sent yet, newest first", () => {
    const local = { id: "s9", receiptNo: "2-000001", saleDate: new Date("2026-12-05T10:00:00.000Z"), customerId: "c1", paymentType: "CREDIT", totalAmount: 30, discount: 0, amountPaid: 0, dueDate: null, items: [{ id: "x", product: { name: "Milk", unit: "EACH" }, quantity: 1, price: 30, discount: 0, productId: "p", saleId: "s9", unitCost: null }], customer: { name: "Karim", phone: null }, cancellation: null } as unknown as LocalSale;
    const { customer: detail } = buildCustomerDetail({ customer, payments: [payment()], sales: [sale()], localSales: [local, { ...local, id: "s1" } as LocalSale], repairs: [], shopName: "Sinta" });
    expect(detail.sales.map((s) => s.id)).toEqual(["s9", "s1"]);
    expect(detail.sales[0]).toMatchObject({ receiptNo: "2-000001", paymentType: "CREDIT", totalAmount: 30 });
    expect(detail.payments[0]).toMatchObject({ kind: "PAYMENT", cashier: { name: "Amine" } });
  });
});

describe("buildDebtsOverview", () => {
  it("ages the debt like the server: oldest credit sale first, overdue after its due date", () => {
    const overview = buildDebtsOverview({
      customers: [customer, { ...customer, id: "c2", name: "Paid", balance: 0 }],
      sales: [sale()],
      localSales: [],
      repairs: [],
      payments: [payment()],
      suppliers: [{ id: "u1", name: "Acme", phone: null, balance: 25, last_payment_date: null }],
      shopName: "Sinta",
      now: new Date("2026-12-06T10:00:00.000Z"),
    });
    expect(overview.receivable).toBe(100);
    expect(overview.overdue).toBe(100);
    expect(overview.payable).toBe(25);
    expect(overview.buckets.days31to60).toBe(100);
    expect(overview.customers).toHaveLength(1);
    expect(overview.customers[0]).toMatchObject({ id: "c1", balance: 100, overdueAmount: 100, oldestAgeDays: 40, lastPaymentDate: "2026-11-01T10:00:00.000Z" });
  });
});

describe("sales the server refused or that were cancelled do not count as debt", () => {
  const local = (over: Record<string, unknown> = {}) =>
    ({ id: "s9", receiptNo: "2-000001", saleDate: new Date("2026-12-05T10:00:00.000Z"), customerId: "c1", paymentType: "CREDIT", totalAmount: 30, discount: 0, amountPaid: 0, dueDate: null, items: [], customer: { name: "Karim", phone: null }, cancellation: null, ...over }) as unknown as LocalSale;
  const input = (localSales: LocalSale[]) => ({ customer: { ...customer, balance: 0 }, payments: [], sales: [], localSales, repairs: [], settings: undefined });
  it("a refused local sale is not in the statement", () => {
    expect(buildStatementDto(input([local()])).lines.map((l) => l.id)).toEqual(["s9"]);
    expect(buildStatementDto(input([local({ refused: { code: "x", error: "x" } })])).lines).toEqual([]);
    expect(buildStatementDto(input([local({ cancellation: { at: new Date("2026-12-05T11:00:00Z"), reason: "r", note: null, byName: "a" } })])).lines).toEqual([]);
  });
  it("a refused local sale is not in the aging", () => {
    const base = { customers: [{ ...customer, balance: 30 }], sales: [], repairs: [], payments: [], suppliers: [], shopName: null, now: new Date("2026-12-06T00:00:00Z") };
    const ok = buildDebtsOverview({ ...base, localSales: [local()] });
    const refused = buildDebtsOverview({ ...base, localSales: [local({ refused: { code: "x", error: "x" } })] });
    expect(ok.customers[0].oldestAgeDays).toBeLessThan(refused.customers[0].oldestAgeDays);
  });
});

describe("the debts overview scales", () => {
  it("2,000 customers with 20,000 sales finish quickly", () => {
    const customers: LocalCustomer[] = Array.from({ length: 2000 }, (_, i) => ({ ...customer, id: `c${i}`, name: `C${i}`, balance: 50 }));
    const sales: LocalCustomerSale[] = Array.from({ length: 20000 }, (_, i) => sale({ id: `s${i}`, customer_id: `c${i % 2000}`, total_amount: 10 }));
    const payments: LocalCustomerPayment[] = Array.from({ length: 4000 }, (_, i) => payment({ id: `p${i}`, customer_id: `c${i % 2000}` }));
    const t0 = performance.now();
    const o = buildDebtsOverview({ customers, sales, localSales: [], repairs: [], payments, suppliers: [], shopName: null, now: new Date("2026-12-06T00:00:00Z") });
    const ms = performance.now() - t0;
    expect(o.customers).toHaveLength(2000);
    expect(ms).toBeLessThan(2000);
  });
});
