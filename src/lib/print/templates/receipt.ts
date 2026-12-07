import { packContentsLabel, type PackContent } from "@/lib/blink/types/sales";
import { esc, formatDateTime, isolate, ltr } from "../html";
import { isThermal, type PaperInput } from "../paper";
import type { ShopHeader, TFn } from "./types";
import { lineTotal } from "@/lib/cart-math";
import { vatFor } from "@/lib/vat";
import { receiptDiscountPercent } from "@/lib/line-price";

/** The slice of a sale a receipt needs (both the POS `Sale` and a history row fit). */
export interface ReceiptSale {
  receiptNo: string;
  saleDate: Date | string;
  totalAmount: number;
  discount: number;
  amountPaid: number;
  items: Array<{
    quantity: number;
    price: number;
    product: { name: string; unit: string };
    packItems?: PackContent[] | null;
    /** Set when the cashier changed this line's price: the list price, shown struck with the discount. */
    listPrice?: number | null;
  }>;
  user?: { name: string | null; companyProfile: ShopHeader | null } | null;
  customer?: { name: string | null; phone?: string | null } | null;
  cashier?: { name: string | null } | null;
  /** Set on a cancelled / refunded sale: the receipt carries a CANCELLED stamp. */
  cancellation?: { at: Date | string } | null;
}

export interface ReceiptOptions {
  sale: ReceiptSale;
  lang: string;
  t: TFn;
  money: (n: number) => string;
  paper: PaperInput;
  showLogo: boolean;
  showFooter: boolean;
}

export const receiptTitle = (sale: ReceiptSale, t: TFn): string =>
  `${t("receipt.title")} #${sale.receiptNo} — ${sale.user?.companyProfile?.name || sale.user?.name || "Blink POS"}`;

/** "-150,00 دج" with the sign kept on the start side of the amount in RTL. */
const minus = (amount: string) => `<bdi dir="ltr">-</bdi>${isolate(amount)}`;

const unitSuffix = (unit: string) => (unit !== "EACH" ? unit : "");

/** Under a line whose price was lowered at the till: the list price struck through and the discount ("-20%"). */
const listNote = (item: ReceiptSale["items"][number], money: (n: number) => string): string => {
  const pct = receiptDiscountPercent(item.listPrice, item.price);
  if (pct === null || item.listPrice === null || item.listPrice === undefined) return "";
  return `<div class="pd-small"><s>${isolate(money(item.listPrice))}</s> <bdi dir="ltr">-${pct}%</bdi></div>`;
};

/** "CANCELLED / ANNULÉE / ملغاة" stamp for a refunded sale (empty for a normal one). */
function cancelStamp(o: ReceiptOptions): string {
  const c = o.sale.cancellation;
  if (!c) return "";
  return `<div class="pd-stamp">${esc(o.t("receipt.cancelled"))}<div class="pd-small">${ltr(formatDateTime(c.at))}</div></div>`;
}

function header(o: ReceiptOptions, sheet: boolean): string {
  const shop = o.sale.user?.companyProfile;
  const logo = o.showLogo && shop?.logoUrl ? `<img class="pd-logo" src="${esc(shop.logoUrl)}" alt="">` : "";
  const tax = (label?: string | null, value?: string | null) =>
    label && value ? `<div>${esc(label)}: ${ltr(value)}</div>` : "";
  const lines = [
    shop?.address ? `<div>${esc(shop.address)}</div>` : "",
    shop?.phone ? `<div>${esc(o.t("receipt.tel"))}: ${ltr(shop.phone)}</div>` : "",
    shop?.email ? `<div>${esc(o.t("receipt.email"))}: ${ltr(shop.email)}</div>` : "",
    tax(shop?.taxId1Label, shop?.taxId1Value),
    tax(shop?.taxId2Label, shop?.taxId2Value),
  ].join("");
  const name = esc(shop?.name || o.sale.user?.name || "Blink POS");
  const title = esc(shop?.invoiceTitle || o.t("receipt.title"));

  if (!sheet) {
    return `<div class="pd-center">${logo}<div class="pd-title">${name}</div>
<div class="pd-small">${title}</div><div class="pd-small pd-avoid">${lines}</div></div>`;
  }
  const date = formatDateTime(o.sale.saleDate);
  return `<div class="pd-head pd-avoid"><div>${logo}<div class="pd-title">${name}</div><div class="pd-small">${lines}</div></div>
<div class="pd-end"><div class="pd-doc-title">${title}</div><div>${esc(o.t("receipt.saleId"))}: ${ltr("#" + o.sale.receiptNo)}</div>
<div>${esc(o.t("receipt.date"))}: ${ltr(date)}</div></div></div>`;
}

/**
 * The VAT part of the totals block (empty when the shop does not show VAT). Prices already include VAT, so the
 * main total is unchanged: "Total incl. VAT" is that total, then the net and the VAT.
 */
function vatRows(o: ReceiptOptions, net: number, row: (label: string, value: string, cls?: string) => string): { total: string; extra: string } | null {
  const v = vatFor(net, o.sale.user?.companyProfile);
  if (!v) return null;
  return {
    total: o.t("receipt.vatTotal"),
    extra: row(o.t("receipt.vatNet"), isolate(o.money(v.net))) + row(o.t("receipt.vatLine", { rate: v.rate }), isolate(o.money(v.vat))),
  };
}

function thermalBody(o: ReceiptOptions): string {
  const { sale, t, money } = o;
  const net = sale.totalAmount - sale.discount;
  const balance = net - sale.amountPaid;
  const soldBy = sale.cashier?.name || sale.user?.name || "";
  const date = formatDateTime(sale.saleDate);
  const row = (label: string, value: string, cls = "") =>
    `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;
  const vat = vatRows(o, net, row);

  const items = sale.items
    .map((item) => {
      const pack =
        item.packItems && item.packItems.length > 0
          ? `<div class="pd-small">${esc(packContentsLabel(item.packItems, t("pos.packFree")))}</div>`
          : "";
      const qty = `${item.quantity}${unitSuffix(item.product.unit)} x ${money(item.price)}`;
      return `<div class="pd-item"><div class="pd-item-name">${esc(item.product.name)}</div>${pack}
<div class="pd-row"><span class="pd-small">${isolate(qty)}</span><span class="pd-bold">${isolate(money(lineTotal(item.price, item.quantity)))}</span></div>${listNote(item, money)}</div>`;
    })
    .join("");

  const footer = o.showFooter
    ? `<div class="pd-sep"></div><div class="pd-center pd-small pd-wrap">${esc(sale.user?.companyProfile?.invoiceFooter || t("receipt.thankYou"))}</div>`
    : "";

  return `${header(o, false)}
${cancelStamp(o)}
<div class="pd-sep"></div>
${row(t("receipt.saleId"), ltr("#" + sale.receiptNo))}
${row(t("receipt.date"), ltr(date))}
${soldBy ? row(t("receipt.soldBy"), isolate(soldBy)) : ""}
${sale.customer?.name ? row(t("receipt.customer"), isolate(sale.customer.name)) : ""}
<div class="pd-sep"></div>
${items}
<div class="pd-sep"></div>
${row(t("pos.subtotal"), isolate(money(sale.totalAmount)))}
${sale.discount > 0 ? row(t("receipt.discount"), minus(money(sale.discount))) : ""}
${row(vat?.total ?? t("pos.total"), isolate(money(net)), "pd-total")}${vat ? "\n" + vat.extra : ""}
<div class="pd-sep"></div>
${row(t("pos.amountPaid"), isolate(money(sale.amountPaid)))}
${Math.abs(balance) >= 0.01 ? row(t("customers.balance"), isolate(money(balance)), "pd-bold") : ""}
${footer}`;
}

function sheetBody(o: ReceiptOptions): string {
  const { sale, t, money } = o;
  const net = sale.totalAmount - sale.discount;
  const balance = net - sale.amountPaid;
  const soldBy = sale.cashier?.name || sale.user?.name || "";
  const row = (label: string, value: string, cls = "") =>
    `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;
  const vat = vatRows(o, net, row);

  const rows = sale.items
    .map((item) => {
      const pack =
        item.packItems && item.packItems.length > 0
          ? `<div class="pd-small">${esc(packContentsLabel(item.packItems, t("pos.packFree")))}</div>`
          : "";
      return `<tr><td>${esc(item.product.name)}${pack}${listNote(item, money)}</td>
<td class="pd-num">${isolate(item.quantity + unitSuffix(item.product.unit))}</td>
<td class="pd-num">${isolate(money(item.price))}</td>
<td class="pd-num pd-bold">${isolate(money(lineTotal(item.price, item.quantity)))}</td></tr>`;
    })
    .join("");

  const parties = `<div class="pd-block pd-avoid">${
    sale.customer?.name
      ? `<div>${esc(t("receipt.customer"))}: <b>${isolate(sale.customer.name)}</b>${sale.customer.phone ? ` · ${ltr(sale.customer.phone)}` : ""}</div>`
      : ""
  }${soldBy ? `<div>${esc(t("receipt.soldBy"))}: ${isolate(soldBy)}</div>` : ""}</div>`;

  const footer = o.showFooter
    ? `<div class="pd-foot pd-avoid pd-wrap">${esc(sale.user?.companyProfile?.invoiceFooter || t("receipt.thankYou"))}</div>`
    : "";

  return `${header(o, true)}${cancelStamp(o)}${parties}
<table><thead><tr><th>${esc(t("receipt.item"))}</th><th class="pd-num">${esc(t("receipt.qty"))}</th>
<th class="pd-num">${esc(t("receipt.price"))}</th><th class="pd-num">${esc(t("pos.total"))}</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="pd-totals pd-avoid">
${row(t("pos.subtotal"), isolate(money(sale.totalAmount)))}
${sale.discount > 0 ? row(t("receipt.discount"), minus(money(sale.discount))) : ""}
${row(vat?.total ?? t("pos.total"), isolate(money(net)), "pd-total")}${vat ? "\n" + vat.extra : ""}
${row(t("pos.amountPaid"), isolate(money(sale.amountPaid)))}
${Math.abs(balance) >= 0.01 ? row(t("customers.balance"), isolate(money(balance)), "pd-bold") : ""}
</div>${footer}`;
}

/** Markup of ONE receipt, laid out for the chosen paper. */
export function receiptBody(o: ReceiptOptions): string {
  return isThermal(o.paper) ? thermalBody(o) : sheetBody(o);
}
