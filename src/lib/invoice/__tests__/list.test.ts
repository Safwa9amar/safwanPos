import { describe, expect, it } from "vitest";
import { filterInvoices, statusOf, type InvoiceStatusRow } from "@/lib/invoice/list";

const row = (number: string, name: string, issued: string, over: Partial<InvoiceStatusRow> = {}): InvoiceStatusRow => ({
  invoice: { id: number, sale_id: "s", number, issued_at: issued, customer_id: null, customer: { name, address: null, phone: null, nif: null, nis: null, rc: null, ai: null }, payment_mode: "cash", stamp: 0, totals: { ht: 1, vat: 0, vat_rate: 0, ttc: 1 }, note: null, updated_at: issued },
  sale: null,
  waiting: false,
  ...over,
});

describe("invoice list", () => {
  const rows = [row("FA26-2-00001", "Amine", "2026-12-01T10:00:00"), row("FA26-2-00002", "Éric", "2026-12-05T10:00:00"), row("FA26-3-00001", "Zoé", "2026-12-09T10:00:00")];
  it("searches number or customer, ignoring case and accents, newest first", () => {
    expect(filterInvoices(rows, { query: "", from: "", to: "" }).map((r) => r.invoice.number)).toEqual(["FA26-3-00001", "FA26-2-00002", "FA26-2-00001"]);
    expect(filterInvoices(rows, { query: "eric", from: "", to: "" })).toHaveLength(1);
    expect(filterInvoices(rows, { query: "fa26-2", from: "", to: "" })).toHaveLength(2);
  });
  it("filters by day, both ends inclusive", () => {
    expect(filterInvoices(rows, { query: "", from: "2026-12-05", to: "2026-12-09" })).toHaveLength(2);
    expect(filterInvoices(rows, { query: "", from: "2026-12-06", to: "" })).toHaveLength(1);
  });
  it("status: cancelled wins over waiting", () => {
    expect(statusOf(row("a", "x", "2026-12-01T10:00:00"))).toBe("synced");
    expect(statusOf(row("a", "x", "2026-12-01T10:00:00", { waiting: true }))).toBe("waiting");
    const sale = { cancelledAt: new Date() } as InvoiceStatusRow["sale"];
    expect(statusOf(row("a", "x", "2026-12-01T10:00:00", { waiting: true, sale }))).toBe("cancelled");
  });
});
