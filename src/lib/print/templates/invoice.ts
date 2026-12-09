import { packContentsLabel, type PackContent } from "@/lib/blink/types/sales";
import { lineTotal } from "@/lib/cart-math";
import { amountInWords } from "@/lib/invoice/amount-in-words";
import type { InvoiceBuyer, InvoiceTotals, InvoicePaymentMode } from "@/lib/invoice/types";
import { roundMoney } from "@/lib/money";
import { esc, formatDateTime, isolate, ltr } from "../html";
import type { ShopHeader, TFn } from "./types";

/** One line of the sale as it was sold (returned quantities are NOT netted: the invoice shows the sale as sold). */
export interface InvoiceLine {
  name: string;
  unit: string;
  quantity: number;
  /** The shelf price (VAT included when the shop shows VAT). */
  price: number;
  packItems?: PackContent[] | null;
}

export interface InvoiceModel {
  t: TFn;
  lang: string;
  money: (n: number) => string;
  showLogo: boolean;
  shop: ShopHeader | null;
  invoice: {
    number: string;
    issuedAt: Date | string;
    buyer: InvoiceBuyer;
    paymentMode: InvoicePaymentMode;
    stamp: number;
    totals: InvoiceTotals;
    note: string | null;
  };
  lines: InvoiceLine[];
  /** The sale's discount (a TTC amount), shown as its own line before the totals. */
  discount: number;
  /** Set when the sale was cancelled: the invoice carries a clear mark. */
  cancelled: { at: Date | string | null } | null;
}

export const invoiceTitle = (m: Pick<InvoiceModel, "t" | "invoice" | "shop">): string =>
  `${m.t("invoices.title")} ${m.invoice.number} — ${m.shop?.name || "Blink POS"}`;

/** Extra stylesheet of the invoice (passed as `extraCss`): black and white, boxed blocks. */
export const INVOICE_CSS = `
.iv-box{border:.3mm solid #000;padding:2mm 3mm;border-radius:1mm}
.iv-parties{display:flex;gap:6mm;align-items:stretch;margin:4mm 0;break-inside:avoid;page-break-inside:avoid}
.iv-parties>div{flex:1;min-width:0}
.iv-label{font-size:.82em;font-weight:700;text-transform:uppercase;margin-bottom:1mm}
.iv-table th{border-top:.3mm solid #000;border-bottom:.3mm solid #000;background:#fff}
.iv-table td{border-bottom:.2mm solid #666}
.iv-table td:first-child,.iv-table th:first-child{width:8mm}
.iv-sum{margin-top:4mm;display:flex;justify-content:space-between;gap:6mm;align-items:flex-start;break-inside:avoid;page-break-inside:avoid}
.iv-sum>.iv-words{flex:1;min-width:0}
.iv-sum .pd-totals{margin:0;width:68mm;border:.3mm solid #000;padding:1.5mm 3mm}
.iv-sum .pd-totals .pd-row.iv-net{border-top:.3mm solid #000;margin-top:1mm;padding-top:1.5mm}
.iv-sign{margin-top:6mm;display:flex;gap:6mm;break-inside:avoid;page-break-inside:avoid}
.iv-sign>div{flex:1;border:.3mm solid #000;min-height:24mm;padding:1.5mm 3mm;font-size:.86em}
.iv-cancel{border:.8mm solid #000;text-align:center;font-weight:700;font-size:1.4em;letter-spacing:0;padding:2mm;margin:3mm 0;break-inside:avoid;page-break-inside:avoid}
`;

const unitSuffix = (unit: string) => (unit !== "EACH" ? ` ${unit}` : "");

function idLine(label: string | null | undefined, value: string | null | undefined): string {
  return label && value ? `<div>${esc(label)}: ${ltr(value)}</div>` : "";
}

function shopBlock(m: InvoiceModel): string {
  const s = m.shop;
  const logo = m.showLogo && s?.logoUrl ? `<img class="pd-logo" src="${esc(s.logoUrl)}" alt="">` : "";
  const lines = [
    s?.address ? `<div>${esc(s.address)}</div>` : "",
    s?.phone ? `<div>${esc(m.t("receipt.tel"))}: ${ltr(s.phone)}</div>` : "",
    s?.email ? `<div>${esc(m.t("receipt.email"))}: ${ltr(s.email)}</div>` : "",
    idLine(s?.taxId1Label, s?.taxId1Value),
    idLine(s?.taxId2Label, s?.taxId2Value),
    idLine(s?.taxId3Label, s?.taxId3Value),
    idLine(s?.taxId4Label, s?.taxId4Value),
  ].join("");
  return `<div>${logo}<div class="pd-title">${esc(s?.name || "Blink POS")}</div><div class="pd-small">${lines}</div></div>`;
}

function buyerBlock(m: InvoiceModel): string {
  const b = m.invoice.buyer;
  const rows = [
    b.address ? `<div>${esc(b.address)}</div>` : "",
    b.phone ? `<div>${esc(m.t("receipt.tel"))}: ${ltr(b.phone)}</div>` : "",
    idLine("NIF", b.nif),
    idLine("NIS", b.nis),
    idLine("RC", b.rc),
    idLine("AI", b.ai),
  ].join("");
  return `<div class="iv-box"><div class="iv-label">${esc(m.t("invoices.buyer"))}</div><div class="pd-bold">${isolate(b.name)}</div><div class="pd-small">${rows}</div></div>`;
}

/** Markup of ONE invoice (A4 / A5). */
export function invoiceBody(m: InvoiceModel): string {
  const { t, money, invoice } = m;
  const { totals } = invoice;
  const vat = totals.vat_rate > 0 ? totals.vat_rate : null;
  const k = vat ? 1 + vat / 100 : 1;
  const netToPay = roundMoney(totals.ttc + invoice.stamp);
  const words = amountInWords(netToPay, m.lang);

  const rows = m.lines
    .map((l, i) => {
      const pack = l.packItems && l.packItems.length > 0 ? `<div class="pd-small">${esc(packContentsLabel(l.packItems, t("pos.packFree")))}</div>` : "";
      const unit = vat ? roundMoney(l.price / k) : l.price;
      const total = vat ? roundMoney(lineTotal(l.price, l.quantity) / k) : lineTotal(l.price, l.quantity);
      return `<tr><td>${ltr(i + 1)}</td><td>${isolate(l.name)}${pack}</td>
<td class="pd-num">${ltr(l.quantity + unitSuffix(l.unit))}</td><td class="pd-num">${isolate(money(unit))}</td><td class="pd-num pd-bold">${isolate(money(total))}</td></tr>`;
    })
    .join("");
  const discountRow =
    m.discount > 0
      ? `<tr><td></td><td class="pd-bold">${esc(t("receipt.discount"))}</td><td></td><td></td><td class="pd-num pd-bold"><bdi dir="ltr">-</bdi>${isolate(money(vat ? roundMoney(m.discount / k) : m.discount))}</td></tr>`
      : "";

  const row = (label: string, value: string, cls = "") => `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${isolate(value)}</span></div>`;
  const totalsRows = vat
    ? row(t("invoices.totalHt"), money(totals.ht)) + row(t("invoices.vat", { rate: vat }), money(totals.vat)) + row(t("invoices.totalTtc"), money(totals.ttc), "pd-bold")
    : row(t("pos.total"), money(totals.ttc), "pd-bold");
  const stampRow = invoice.stamp > 0 ? row(t("invoices.stamp"), money(invoice.stamp)) : "";
  const net = `<div class="pd-row pd-total iv-net"><span>${esc(t("invoices.netToPay"))}</span><span>${isolate(money(netToPay))}</span></div>`;

  const cancelMark = m.cancelled
    ? `<div class="iv-cancel">${esc(t("invoices.cancelledSale"))}${m.cancelled.at ? `<div class="pd-small pd-bold">${ltr(formatDateTime(m.cancelled.at))}</div>` : ""}</div>`
    : "";

  return `<div class="pd-head pd-avoid">${shopBlock(m)}
<div class="pd-end"><div class="pd-doc-title">${esc(t("invoices.title"))}</div>
<div>${esc(t("invoices.number"))}: <b>${ltr(invoice.number)}</b></div>
<div>${esc(t("receipt.date"))}: ${ltr(formatDateTime(invoice.issuedAt, false))}</div></div></div>
${cancelMark}
<div class="iv-parties">${buyerBlock(m)}</div>
<table class="iv-table"><thead><tr><th>${esc(t("invoices.colNo"))}</th><th>${esc(t("invoices.colDesignation"))}</th><th class="pd-num">${esc(t("receipt.qty"))}</th>
<th class="pd-num">${esc(vat ? t("invoices.unitPriceHt") : t("receipt.price"))}</th><th class="pd-num">${esc(vat ? t("invoices.lineTotalHt") : t("pos.total"))}</th></tr></thead>
<tbody>${rows}${discountRow}</tbody></table>
<div class="iv-sum"><div class="iv-words">
${words ? `<div class="pd-bold">${esc(t("invoices.amountWords"))}</div><div>${esc(words)}</div>` : ""}
<div style="margin-top:2mm">${esc(t("invoices.paymentMode"))}: <b>${esc(t(`invoices.mode.${invoice.paymentMode}`))}</b></div>
${invoice.note ? `<div style="margin-top:2mm" class="pd-wrap pd-small">${esc(invoice.note)}</div>` : ""}
</div><div class="pd-totals">${totalsRows}${stampRow}${net}</div></div>
<div class="iv-sign"><div>${esc(t("invoices.sellerSignature"))}</div><div>${esc(t("invoices.buyerSignature"))}</div></div>
${m.shop?.invoiceFooter ? `<div class="pd-foot pd-avoid pd-wrap">${esc(m.shop.invoiceFooter)}</div>` : ""}`;
}
