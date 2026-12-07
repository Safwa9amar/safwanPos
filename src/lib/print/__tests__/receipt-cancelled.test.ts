import { describe, expect, it } from "vitest";

import { receiptBody, type ReceiptSale } from "../templates/receipt";

const sale: ReceiptSale = {
  receiptNo: "AB12CD34",
  saleDate: "2026-11-30T10:00:00Z",
  totalAmount: 100,
  discount: 0,
  amountPaid: 100,
  items: [{ quantity: 1, price: 100, product: { name: "Oil", unit: "EACH" } }],
};
const t = (k: string) => (k === "receipt.cancelled" ? "CANCELLED <b>" : k);
const money = (n: number) => String(n);

describe("receipt of a cancelled sale", () => {
  for (const paper of ["80mm", "A4"] as const) {
    it(`stamps CANCELLED (escaped) on ${paper}`, () => {
      const html = receiptBody({ sale: { ...sale, cancellation: { at: "2026-11-30T11:00:00Z" } }, lang: "en", t, money, paper, showLogo: false, showFooter: false });
      expect(html).toContain("pd-stamp");
      expect(html).toContain("CANCELLED &lt;b&gt;");
    });
    it(`has no stamp for a normal sale on ${paper}`, () => {
      const html = receiptBody({ sale, lang: "en", t, money, paper, showLogo: false, showFooter: false });
      expect(html).not.toContain("pd-stamp");
    });
  }
});

describe("receipt line with a changed price", () => {
  const changed: ReceiptSale = { ...sale, items: [{ quantity: 1, price: 80, listPrice: 100, product: { name: "Oil", unit: "EACH" } }] };
  for (const paper of ["80mm", "A4"] as const) {
    it(`shows the list price struck and the discount on ${paper}`, () => {
      const html = receiptBody({ sale: changed, lang: "en", t, money, paper, showLogo: false, showFooter: false });
      expect(html).toContain("<s>");
      expect(html).toContain("-20%");
    });
    it(`shows nothing extra for an untouched line on ${paper}`, () => {
      expect(receiptBody({ sale, lang: "en", t, money, paper, showLogo: false, showFooter: false })).not.toContain("<s>");
    });
  }
});
