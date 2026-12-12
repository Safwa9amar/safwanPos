import { describe, expect, it } from "vitest";
import { invoiceNumber, invoiceSeqKey, normalizeInvoicePrefix } from "@/lib/invoice/number";
import { parseStampSettings, stampDuty } from "@/lib/invoice/stamp-duty";
import { invoiceTotals } from "@/lib/invoice/totals";

describe("invoiceNumber", () => {
  it("formats prefix, year, till and counter", () => {
    expect(invoiceNumber("FA", 2026, 2, 1)).toBe("FA26-2-00001");
    expect(invoiceNumber(null, 2026, 12, 123)).toBe("FA26-12-00123");
    expect(invoiceNumber("fc-1", 2027, 1, 100000)).toBe("FC-127-1-100000");
  });
  it("falls back on a bad prefix", () => {
    expect(normalizeInvoicePrefix("a b")).toBe("FA");
    expect(normalizeInvoicePrefix("toolongprefix")).toBe("FA");
    expect(normalizeInvoicePrefix("")).toBe("FA");
  });
  it("keeps one counter per year", () => {
    expect(invoiceSeqKey(2026)).not.toBe(invoiceSeqKey(2027));
  });
});

describe("stampDuty", () => {
  const on = { stampMode: "cash" as const, stampRate: 1, stampMin: 5, stampMax: 2500 };
  it("is 0 unless cash on a shop that charges it", () => {
    expect(stampDuty(10000, "card", on)).toBe(0);
    expect(stampDuty(10000, "cash", { ...on, stampMode: "none" })).toBe(0);
    expect(stampDuty(10000, "cash", null)).toBe(0);
  });
  it("applies rate, min and max, rounded", () => {
    expect(stampDuty(10000, "cash", on)).toBe(100);
    expect(stampDuty(100, "cash", on)).toBe(5);
    expect(stampDuty(1_000_000, "cash", on)).toBe(2500);
    expect(stampDuty(1_000_000, "cash", { ...on, stampMax: null })).toBe(10000);
    expect(stampDuty(333.33, "cash", { ...on, stampMin: 0 })).toBe(3.33);
  });
  it("parses settings", () => {
    expect(parseStampSettings({}).stampMode).toBe("none");
    expect(parseStampSettings({ stamp_mode: "cash" })).toEqual({ stampMode: "cash", stampRate: 1, stampMin: 0, stampMax: null });
    expect(parseStampSettings({ stamp_mode: "cash", stamp_rate: "1.5", stamp_min: "5", stamp_max: "2500" })).toEqual({ stampMode: "cash", stampRate: 1.5, stampMin: 5, stampMax: 2500 });
  });
});

describe("invoiceTotals", () => {
  it("cuts the VAT out of the total", () => {
    expect(invoiceTotals(119, { vatMode: "included", vatRate: 19 })).toEqual({ ht: 100, vat: 19, vat_rate: 19, ttc: 119 });
    expect(invoiceTotals(119, { vatMode: "none" })).toEqual({ ht: 119, vat: 0, vat_rate: 0, ttc: 119 });
  });
});
