import { describe, expect, it } from "vitest";

import { returnSlipBody, returnSlipTitle, type ReturnSlipData } from "../templates/return-slip";

const slip: ReturnSlipData = {
  receiptNo: "AB12CD34",
  saleDate: "2026-11-30T10:00:00Z",
  returnedAt: "2026-12-02T09:30:00Z",
  shop: { name: "Ya <b>Shop", logoUrl: null, phone: "0555 12 34 56", address: "Rue 1" },
  customerName: "Karim",
  lines: [
    { title: "Milk <i>1L", quantity: 2, unit: "EACH", unitPrice: 110, amount: 198 },
    { title: "Flour", quantity: 1.25, unit: "KG", unitPrice: 80, amount: 90 },
  ],
  amount: 288,
  refundCash: 100,
  refundCredit: 188,
  reasonLabel: "Damaged",
  note: "box <script>",
  staffName: "Salim",
  restock: true,
};
const t = (k: string) => k;
const money = (n: number) => `${n} DA`;

describe("return slip", () => {
  for (const paper of ["58mm", "80mm", "A4"] as const) {
    describe(paper, () => {
      const html = returnSlipBody({ slip, lang: "en", t, money, paper, showLogo: false });
      it("has the shop header, the Return title and the original receipt", () => {
        expect(html).toContain("Ya &lt;b&gt;Shop");
        expect(html).toContain("history.return.slip.title");
        expect(html).toContain("#AB12CD34");
      });
      it("lists the returned lines (escaped) with the weighed quantity", () => {
        expect(html).toContain("Milk &lt;i&gt;1L");
        expect(html).toContain("1.25");
        expect(html).not.toContain("<i>1L");
      });
      it("shows the value, the cash back and the debt removed", () => {
        expect(html).toContain("288 DA");
        expect(html).toContain("history.return.backInCash");
        expect(html).toContain("100 DA");
        expect(html).toContain("history.return.removedFromDebt");
        expect(html).toContain("188 DA");
      });
      it("shows the reason, the note (escaped), the staff name and the stock line", () => {
        expect(html).toContain("Damaged");
        expect(html).toContain("box &lt;script&gt;");
        expect(html).toContain("Salim");
        expect(html).toContain("history.return.slip.restocked");
      });
      it("leaves out the debt row when nothing was removed, and says when nothing is refunded", () => {
        const cash = returnSlipBody({ slip: { ...slip, refundCredit: 0 }, lang: "en", t, money, paper, showLogo: false });
        expect(cash).not.toContain("history.return.removedFromDebt");
        const none = returnSlipBody({ slip: { ...slip, refundCash: 0, refundCredit: 0, restock: false }, lang: "en", t, money, paper, showLogo: false });
        expect(none).toContain("history.return.nothingToRefund");
        expect(none).toContain("history.return.slip.notRestocked");
      });
    });
  }
  it("titles the document with the receipt and the shop", () => {
    expect(returnSlipTitle(slip, t)).toBe("history.return.slip.title #AB12CD34 — Ya <b>Shop");
  });
});
