import { describe, expect, it } from "vitest";

import {
  computeRepairTotals,
  formatTicket,
  isOpenStatus,
  nextStatus,
  parseTicketQuery,
  repairCreditAsCharge,
  warrantyStatus,
} from "../repairs";

describe("computeRepairTotals", () => {
  const base = { laborCost: 0, discount: 0, creditAmount: 0, parts: [], payments: [] };

  it("adds labour and parts, less the discount", () => {
    const totals = computeRepairTotals({
      ...base,
      laborCost: 1500,
      discount: 500,
      parts: [
        { quantity: 1, unitCost: 4000, unitPrice: 6000 },
        { quantity: 2, unitCost: 100, unitPrice: 250 },
      ],
    });
    expect(totals).toMatchObject({ partsPrice: 6500, partsCost: 4200, total: 7500, profit: 3300 });
  });

  it("nets deposits, payments and refunds, and subtracts credit", () => {
    const totals = computeRepairTotals({
      ...base,
      laborCost: 3000,
      creditAmount: 1000,
      payments: [
        { kind: "DEPOSIT", amount: 1500 },
        { kind: "PAYMENT", amount: 700 },
        { kind: "REFUND", amount: 200 },
      ],
    });
    expect(totals.paid).toBe(2000);
    expect(totals.balanceDue).toBe(0);
  });

  it("reports a refund owed when the deposit exceeds the bill", () => {
    const totals = computeRepairTotals({
      ...base,
      laborCost: 1000,
      payments: [{ kind: "DEPOSIT", amount: 1500 }],
    });
    expect(totals.balanceDue).toBe(-500);
  });

  it("never lets a discount make the total negative", () => {
    expect(computeRepairTotals({ ...base, laborCost: 100, discount: 500 }).total).toBe(0);
  });
});

describe("workflow", () => {
  it("steps through the repair", () => {
    expect(nextStatus("RECEIVED")).toBe("DIAGNOSING");
    expect(nextStatus("WAITING_PARTS")).toBe("IN_REPAIR");
    expect(nextStatus("IN_REPAIR")).toBe("READY");
    expect(nextStatus("READY")).toBeNull();
  });
  it("knows which jobs are still open", () => {
    expect(isOpenStatus("READY")).toBe(true);
    expect(isOpenStatus("COLLECTED")).toBe(false);
    expect(isOpenStatus("CANCELLED")).toBe(false);
  });
});

describe("warrantyStatus", () => {
  const collectedAt = new Date("2026-09-01T10:00:00Z");
  it("covers the device for the warranty period after collection", () => {
    const w = warrantyStatus({ collectedAt, warrantyDays: 30 }, new Date("2026-09-20T00:00:00Z"));
    expect(w.active).toBe(true);
    expect(w.until?.toISOString()).toBe("2026-10-01T10:00:00.000Z");
  });
  it("expires after it", () => {
    expect(warrantyStatus({ collectedAt, warrantyDays: 30 }, new Date("2026-10-02T00:00:00Z")).active).toBe(false);
  });
  it("has no cover before collection or without warranty days", () => {
    expect(warrantyStatus({ collectedAt: null, warrantyDays: 30 }).until).toBeNull();
    expect(warrantyStatus({ collectedAt, warrantyDays: 0 }).active).toBe(false);
  });
});

describe("tickets", () => {
  it("formats with padding", () => {
    expect(formatTicket(42)).toBe("R-0042");
    expect(formatTicket(12345)).toBe("R-12345");
  });
  it("parses what staff type or scan", () => {
    for (const q of ["R-0042", "r42", "#42", "42", " R-42 "]) expect(parseTicketQuery(q)).toBe(42);
  });
  it("does not treat phone numbers or text as tickets", () => {
    expect(parseTicketQuery("0661223344")).toBeNull();
    expect(parseTicketQuery("iphone")).toBeNull();
    expect(parseTicketQuery("0")).toBeNull();
  });
});

describe("repairCreditAsCharge", () => {
  it("turns credit left at collection into an agable charge", () => {
    expect(
      repairCreditAsCharge({ id: "j", collectedAt: "2026-09-01", dueDate: null, creditAmount: 900, updatedAt: "2026-09-02" })
    ).toMatchObject({ id: "j", saleDate: "2026-09-01", totalAmount: 900, amountPaid: 0 });
  });
  it("ignores jobs with nothing on credit", () => {
    expect(repairCreditAsCharge({ id: "j", collectedAt: null, dueDate: null, creditAmount: 0, updatedAt: "x" })).toBeNull();
  });
});
