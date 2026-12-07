import { describe, expect, it } from "vitest";

import { cashSessionBody, cashSessionTitle, type CashSessionPrint } from "../templates/cash-session";

const data: CashSessionPrint = {
  openedAt: "2026-12-07T08:00:00Z",
  closedAt: "2026-12-07T18:30:00Z",
  openedBy: "Amine <b>",
  closedBy: "Sara",
  till: { code: 2, name: "Front till" },
  openNote: null,
  closeNote: "Counted twice & <ok>",
  summary: { opening_float: 5000, cash_sales: 1500, cash_sales_count: 4, credit_deposits: 500, debt_payments: 400, cash_in: 1000, cash_out: 350, refunds_cash: 700, card_sales: 800, credit_sales: 2000, sales_count: 7, expected_cash: 7350 },
  countedCash: 7300,
  difference: -50,
  movements: [
    { kind: "in", amount: 1000, reason: "change", note: null, createdAt: "2026-12-07T09:00:00Z" },
    { kind: "out", amount: 350, reason: "supplier", note: "Milk <crate>", createdAt: "2026-12-07T10:00:00Z" },
  ],
};
const t = (k: string, o?: Record<string, unknown>) => (o?.count !== undefined ? `${k}:${o.count}` : k);
const money = (n: number) => `${n} DA`;

describe("cash drawer report", () => {
  for (const paper of ["58mm", "80mm", "A4"] as const) {
    it(`prints the breakdown, the count and the difference on ${paper}`, () => {
      const html = cashSessionBody({ data, shopName: "A&B", lang: "ar", t, money, paper });
      expect(html).toContain("A&amp;B");
      expect(html).toContain("cash.row.opening");
      expect(html).toContain("5000 DA");
      expect(html).toContain("cash.row.cashSales:4");
      expect(html).toContain("-350 DA");
      expect(html).toContain("-700 DA");
      expect(html).toContain("7350 DA");
      expect(html).toContain("7300 DA");
      expect(html).toContain("-50 DA");
      expect(html).toContain("cash.diff.shortage");
      expect(html).toContain("07/12/2026");
    });
  }

  it("escapes names and notes, and lists the movements with their reason", () => {
    const html = cashSessionBody({ data, shopName: null, lang: "fr", t, money, paper: "80mm" });
    expect(html).toContain("Amine &lt;b&gt;");
    expect(html).toContain("Counted twice &amp; &lt;ok&gt;");
    expect(html).toContain("Milk &lt;crate&gt;");
    expect(html).toContain("cash.reason.supplier");
    expect(html).toContain("+1000 DA");
    expect(html).not.toContain("<b>");
  });

  it("a thermal roll has no A4 column, a sheet has", () => {
    expect(cashSessionBody({ data, shopName: null, lang: "en", t, money, paper: "58mm" })).not.toContain("max-width:120mm");
    expect(cashSessionBody({ data, shopName: null, lang: "en", t, money, paper: "A4" })).toContain("max-width:120mm");
  });

  it("a drawer that is still open prints no count, difference or closing time", () => {
    const html = cashSessionBody({ data: { ...data, closedAt: null, closedBy: null, countedCash: null, difference: null, movements: [] }, shopName: null, lang: "en", t, money, paper: "80mm" });
    expect(html).not.toContain("cash.row.counted");
    expect(html).not.toContain("cash.row.difference");
    expect(html).not.toContain("cash.report.closedAt");
    expect(html).not.toContain("cash.report.movements");
  });

  it("titles the document with the opening day", () => {
    expect(cashSessionTitle(data, t)).toBe("cash.report.title 07/12/2026");
  });
});
