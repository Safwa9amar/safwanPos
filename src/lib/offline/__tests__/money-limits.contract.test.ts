import { describe, expect, it } from "vitest";

import { CategorySchema, CustomerSchema, ExpenseSchema, IncomeEntrySchema, MONEY_LIMITS, PaymentSchema, VoidPaymentSchema, WriteOffSchema } from "@/lib/offline/money-schemas";

/** The limits blink-server enforces (validators/pos-customers.ts, pos-finance.ts). If the server changes, change both. */
describe("the till's checks are as strict as the server's", () => {
  it("lists the limits", () => {
    expect(MONEY_LIMITS).toEqual({ name: 190, phone: 40, email: 190, address: 300, notes: 500, reason: 190, description: 500, details: 500, personName: 60, categoryName: 80, amount: 999_999_999 });
  });
  const ok = { name: "A", expenseDate: "2026-12-06", categoryId: "c", personName: "P" };
  it("trims before checking for empty", () => {
    expect(CustomerSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(CustomerSchema.parse({ name: " Amine ", phone: " 055 " })).toMatchObject({ name: "Amine", phone: "055" });
    expect(ExpenseSchema.safeParse({ ...ok, description: "  ", amount: 5 }).success).toBe(false);
    expect(IncomeEntrySchema.safeParse({ ...ok, details: "  ", amount: 5 }).success).toBe(false);
    expect(CategorySchema.safeParse({ name: "  " }).success).toBe(false);
    expect(VoidPaymentSchema.safeParse({ paymentId: "p", reason: " " }).success).toBe(false);
  });
  it("enforces the maximum lengths", () => {
    expect(CustomerSchema.safeParse({ name: "x".repeat(190) }).success).toBe(true);
    expect(CustomerSchema.safeParse({ name: "x".repeat(191) }).success).toBe(false);
    expect(CustomerSchema.safeParse({ name: "a", phone: "1".repeat(41) }).success).toBe(false);
    expect(CustomerSchema.safeParse({ name: "a", address: "x".repeat(301) }).success).toBe(false);
    expect(PaymentSchema.safeParse({ customerId: "c", amount: 5, notes: "x".repeat(501) }).success).toBe(false);
    expect(ExpenseSchema.safeParse({ ...ok, description: "x".repeat(501), amount: 5 }).success).toBe(false);
    expect(IncomeEntrySchema.safeParse({ ...ok, details: "x".repeat(501), amount: 5 }).success).toBe(false);
    expect(CategorySchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(CategorySchema.safeParse({ name: "x".repeat(80) }).success).toBe(true);
    expect(WriteOffSchema.safeParse({ customerId: "c", amount: 5, reason: "x".repeat(191) }).success).toBe(false);
  });
  it("caps an amount at 999,999,999 and refuses one that rounds to zero", () => {
    expect(PaymentSchema.safeParse({ customerId: "c", amount: 999_999_999 }).success).toBe(true);
    expect(PaymentSchema.safeParse({ customerId: "c", amount: 1_000_000_000 }).success).toBe(false);
    expect(PaymentSchema.safeParse({ customerId: "c", amount: 0.004 }).success).toBe(false);
    expect(PaymentSchema.safeParse({ customerId: "c", amount: 0.01 }).success).toBe(true);
    expect(WriteOffSchema.safeParse({ customerId: "c", amount: 0.004, reason: "r" }).success).toBe(false);
    expect(ExpenseSchema.safeParse({ ...ok, description: "d", amount: 0.003 }).success).toBe(false);
    expect(IncomeEntrySchema.safeParse({ ...ok, details: "d", amount: 1_000_000_000 }).success).toBe(false);
  });
});
