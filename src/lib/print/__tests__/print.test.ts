import { describe, expect, it } from "vitest";
import { LABEL_50x30, contentWidthMm, pageCss, rollPaperFor, sheetPaperFor } from "../paper";
import { DEFAULT_PRINT_SETTINGS, parsePrintSettings } from "../settings";
import { buildPrintDocument, dirOf, esc, ltr, repeatCopies } from "../html";
import { slicePages } from "../pdf";
import { receiptBody } from "../templates/receipt";

describe("pageCss", () => {
  it("never leaves a page margin (that is where browsers print headers/footers)", () => {
    for (const p of ["80mm", "58mm", "A4", "A5"] as const) expect(pageCss(p, 100)).toContain("margin: 0;");
  });
  it("sizes roll paper from the measured height, never `auto`", () => {
    expect(pageCss("80mm", 120.2)).toBe("@page { size: 80mm 123mm; margin: 0; }");
    expect(pageCss("58mm", 50)).not.toContain("auto");
  });
  it("uses fixed sizes for sheets and labels", () => {
    expect(pageCss("A4")).toBe("@page { size: 210mm 297mm; margin: 0; }");
    expect(pageCss("A5")).toContain("148mm 210mm");
    expect(pageCss(LABEL_50x30)).toContain("50mm 30mm");
  });
  it("derives the printable width", () => {
    expect(contentWidthMm("80mm")).toBe(72);
    expect(contentWidthMm("58mm")).toBe(48);
  });
  it("falls back to a sensible paper per document kind", () => {
    expect(sheetPaperFor("80mm")).toBe("A4");
    expect(sheetPaperFor("A5")).toBe("A5");
    expect(rollPaperFor("A4")).toBe("80mm");
    expect(rollPaperFor("58mm")).toBe("58mm");
  });
});

describe("parsePrintSettings", () => {
  it("defaults on null, junk and bad JSON", () => {
    expect(parsePrintSettings(null)).toEqual(DEFAULT_PRINT_SETTINGS);
    expect(parsePrintSettings("{nope")).toEqual(DEFAULT_PRINT_SETTINGS);
    expect(parsePrintSettings("42")).toEqual(DEFAULT_PRINT_SETTINGS);
  });
  it("keeps valid values and repairs invalid ones", () => {
    const s = parsePrintSettings(JSON.stringify({ paper: "58mm", copies: 3, autoPrint: true, showLogo: false }));
    expect(s).toMatchObject({ paper: "58mm", copies: 3, autoPrint: true, showLogo: false, showFooter: true });
    expect(parsePrintSettings({ paper: "Letter", copies: 9 })).toMatchObject({ paper: "80mm", copies: 1 });
  });
});

describe("html helpers", () => {
  it("escapes and isolates", () => {
    expect(esc(`<b>"x"&</b>`)).toBe("&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;");
    expect(ltr("#8B4C8A7E")).toBe('<bdi dir="ltr">#8B4C8A7E</bdi>');
  });
  it("repeats the content once per copy, clamped to 1-3", () => {
    expect(repeatCopies("x", 2).match(/pd-copy/g)).toHaveLength(2);
    expect(repeatCopies("x", 9).match(/pd-copy/g)).toHaveLength(3);
    expect(repeatCopies("x", 0).match(/pd-copy/g)).toHaveLength(1);
  });
  it("maps language to direction", () => {
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("fr-FR")).toBe("ltr");
  });
  it("builds a document with lang, dir, title and @page", () => {
    const html = buildPrintDocument({ body: "<p>hi</p>", paper: "80mm", lang: "ar", title: "Receipt #1 — <Shop>", copies: 2 });
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain("<title>Receipt #1 — &lt;Shop&gt;</title>");
    expect(html).toContain("@page { size: 80mm");
    expect(html.match(/class="pd-copy"/g)).toHaveLength(2);
  });
});

describe("slicePages", () => {
  it("cuts between rows, not through them", () => {
    // rows 40 tall, page 100 tall: cut at 80, not 100
    const rows = [40, 80, 120, 160, 200, 240];
    expect(slicePages(0, 240, 100, rows)).toEqual([[0, 80], [80, 160], [160, 240]]);
  });
  it("falls back to a hard cut when a block is taller than a page", () => {
    expect(slicePages(0, 250, 100, [250])).toEqual([[0, 100], [100, 200], [200, 250]]);
  });
});

describe("receiptBody", () => {
  const sale = {
    receiptNo: "8B4C8A7E",
    saleDate: new Date("2026-11-30T13:35:00Z"),
    totalAmount: 400,
    discount: 0,
    amountPaid: 400,
    items: [{ quantity: 2, price: 200, product: { name: "Café <b>", unit: "EACH" } }],
    user: { name: "Shop", companyProfile: { name: "My Shop", logoUrl: "https://x/logo.png", phone: "0555", address: "Alger", invoiceFooter: null, email: null, website: null, taxId1Label: null, taxId1Value: null, taxId2Label: null, taxId2Value: null, invoiceTitle: null } },
  };
  const base = { sale, lang: "en", t: (k: string) => k, money: (n: number) => `${n} Da`, showLogo: true, showFooter: true };
  it("escapes user text and isolates ids", () => {
    const html = receiptBody({ ...base, paper: "80mm" });
    expect(html).toContain("Café &lt;b&gt;");
    expect(html).toContain('<bdi dir="ltr">#8B4C8A7E</bdi>');
    expect(html).toContain("2 x 200 Da");
  });
  it("honours the logo and footer switches", () => {
    const off = receiptBody({ ...base, paper: "80mm", showLogo: false, showFooter: false });
    expect(off).not.toContain("<img");
    expect(off).not.toContain("receipt.thankYou");
  });
  describe("VAT", () => {
    const vatSale = (profile: Record<string, unknown>, discount = 0) => ({
      ...sale,
      totalAmount: 119 + discount,
      discount,
      user: { name: "Shop", companyProfile: { ...sale.user.companyProfile, ...profile } },
    });
    const t = (k: string, o?: Record<string, unknown>) => (o?.rate !== undefined ? `${k}:${o.rate}` : k);
    it("is untouched when VAT is off", () => {
      for (const paper of ["80mm", "A4"] as const) {
        const off = receiptBody({ ...base, paper });
        expect(receiptBody({ ...base, paper, sale: vatSale({ vatMode: "none", vatRate: 19 }, 0) })).not.toContain("receipt.vat");
        expect(off).not.toContain("receipt.vat");
        expect(off).toContain("pos.total");
      }
    });
    it("adds net and VAT after the total on thermal and A4", () => {
      for (const paper of ["58mm", "80mm", "A4"] as const) {
        const html = receiptBody({ ...base, t, paper, sale: vatSale({ vatMode: "included", vatRate: 19 }) });
        expect(html).toContain("receipt.vatTotal");
        expect(html).toContain("receipt.vatNet");
        expect(html).toContain("receipt.vatLine:19");
        expect(html).toContain("100 Da");
        expect(html).toContain("19 Da");
        expect(html.indexOf("receipt.vatTotal")).toBeLessThan(html.indexOf("receipt.vatNet"));
        expect(html.indexOf("receipt.vatNet")).toBeLessThan(html.indexOf("receipt.vatLine"));
      }
    });
    it("computes the VAT on the amount after the discount", () => {
      const html = receiptBody({ ...base, t, paper: "80mm", sale: vatSale({ vatMode: "included", vatRate: 19 }, 100) });
      expect(html).toContain("100 Da"); // net of the 119 paid, not of the 219 subtotal
      expect(html).not.toContain("184.03 Da");
    });
  });
  it("uses a table with a header on A4", () => {
    expect(receiptBody({ ...base, paper: "A4" })).toContain("<thead>");
    expect(receiptBody({ ...base, paper: "80mm" })).not.toContain("<table");
  });
});
