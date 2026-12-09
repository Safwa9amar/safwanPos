import { describe, expect, it } from "vitest";
import { buildPrintDocument } from "../html";
import { INVOICE_CSS, invoiceBody, type InvoiceModel } from "../templates/invoice";

const t = (key: string, o?: Record<string, unknown>) => (o?.rate !== undefined ? `${key}:${o.rate}` : key);
const base = (over: Partial<InvoiceModel> = {}, vatRate = 19): InvoiceModel => ({
  t,
  lang: "fr",
  money: (n) => `${n.toFixed(2)} DA`,
  showLogo: true,
  shop: { name: "Ma Boutique", logoUrl: null, address: "1 rue X", phone: "0555", email: "a@b.dz", taxId1Label: "NIF", taxId1Value: "111", taxId2Label: "NIS", taxId2Value: "222", taxId3Label: "RC", taxId3Value: "333", taxId4Label: "AI", taxId4Value: "444", invoiceFooter: "Merci" },
  invoice: {
    number: "FA26-2-00001", issuedAt: new Date(2026, 11, 9, 10, 0), paymentMode: "cash", stamp: 12,
    buyer: { name: "Client <SARL>", address: "Rue Y", phone: null, nif: "N1", nis: null, rc: "R1", ai: null },
    totals: vatRate ? { ht: 100, vat: 19, vat_rate: vatRate, ttc: 119 } : { ht: 119, vat: 0, vat_rate: 0, ttc: 119 },
    note: "Livraison",
  },
  lines: [{ name: "Cola", unit: "EACH", quantity: 2, price: 59.5, packItems: null }],
  discount: 0,
  cancelled: null,
  ...over,
});

describe("invoiceBody", () => {
  it("shows the shop ids 1-4, the title, the number and only the filled buyer ids", () => {
    const html = invoiceBody(base());
    for (const id of ["111", "222", "333", "444", "FA26-2-00001", "N1", "R1"]) expect(html).toContain(id);
    expect(html.match(/NIS: /g)).toHaveLength(1); // the shop's own; the buyer has none
    expect(html).toContain("Client &lt;SARL&gt;");
    expect(html).toContain("invoices.title");
  });
  it("with VAT: HT columns, totals HT / TVA / TTC, stamp, net to pay and the amount in words", () => {
    const html = invoiceBody(base());
    expect(html).toContain("invoices.unitPriceHt");
    expect(html).toContain("50.00 DA"); // 59.5 / 1.19
    expect(html).toContain("100.00 DA");
    expect(html).toContain("invoices.vat:19");
    expect(html).toContain("119.00 DA");
    expect(html).toContain("12.00 DA");
    expect(html).toContain("131.00 DA");
    expect(html).toContain("Cent trente et un dinars");
  });
  it("without VAT: one total, no HT columns", () => {
    const html = invoiceBody(base({}, 0));
    expect(html).not.toContain("invoices.unitPriceHt");
    expect(html).not.toContain("invoices.totalHt");
  });
  it("no stamp row when the stamp is 0; discount is its own line; packs list contents", () => {
    const m = base({ discount: 10, lines: [{ name: "Pack", unit: "PACK", quantity: 1, price: 119, packItems: [{ name: "Lait", quantity: 2, freeQty: 0 }] }] });
    m.invoice.stamp = 0;
    const html = invoiceBody(m);
    expect(html).not.toContain("invoices.stamp");
    expect(html).toContain("receipt.discount");
    expect(html).toContain("Lait");
  });
  it("marks a cancelled sale", () => {
    expect(invoiceBody(base({ cancelled: { at: new Date(2026, 11, 10) } }))).toContain("invoices.cancelledSale");
    expect(invoiceBody(base())).not.toContain("invoices.cancelledSale");
  });
  it("is Arabic in RTL with the words in Arabic, on A5 too", () => {
    const m = base({ lang: "ar" });
    const doc = buildPrintDocument({ body: invoiceBody(m), paper: "A5", lang: "ar", title: "x", extraCss: INVOICE_CSS });
    expect(doc).toContain('dir="rtl"');
    expect(doc).toContain("@page { size: 148mm 210mm");
    expect(doc).toContain("مائة وواحد وثلاثون دينارًا");
  });
  it("repeats the header and keeps rows and totals whole", () => {
    const doc = buildPrintDocument({ body: invoiceBody(base()), paper: "A4", lang: "fr", title: "x", extraCss: INVOICE_CSS });
    expect(doc).toContain("thead{display:table-header-group}");
    expect(doc).toContain("tr,.pd-avoid{break-inside:avoid");
    expect(doc).toContain(".iv-sum{");
  });
});
