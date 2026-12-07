import { esc, formatDateTime, isolate, ltr } from "../html";
import { isThermal, type PaperInput } from "../paper";
import type { ShopHeader, TFn } from "./types";

/** What a return slip needs: the original sale's reference, the returned lines and where the money went. */
export interface ReturnSlipData {
  /** The original sale. */
  receiptNo: string;
  saleDate: Date | string;
  /** When the return was made. */
  returnedAt: Date | string;
  shop?: ShopHeader | null;
  shopName?: string | null;
  customerName?: string | null;
  lines: Array<{ title: string; quantity: number; unit: string; unitPrice: number; amount: number }>;
  /** Value returned (after the sale's discount share). */
  amount: number;
  refundCash: number;
  refundCredit: number;
  /** Already translated reason ("Customer returned the items"). */
  reasonLabel: string;
  note?: string | null;
  staffName?: string | null;
  restock: boolean;
}

export interface ReturnSlipOptions {
  slip: ReturnSlipData;
  lang: string;
  t: TFn;
  money: (n: number) => string;
  paper: PaperInput;
  showLogo: boolean;
}

export const returnSlipTitle = (slip: ReturnSlipData, t: TFn): string => `${t("history.return.slip.title")} #${slip.receiptNo} — ${slip.shop?.name || slip.shopName || "Blink POS"}`;

const unitSuffix = (unit: string) => (unit && unit.toUpperCase() !== "EACH" ? unit : "");

function header(o: ReturnSlipOptions, sheet: boolean): string {
  const shop = o.slip.shop;
  const logo = o.showLogo && shop?.logoUrl ? `<img class="pd-logo" src="${esc(shop.logoUrl)}" alt="">` : "";
  const tax = (label?: string | null, value?: string | null) => (label && value ? `<div>${esc(label)}: ${ltr(value)}</div>` : "");
  const lines = [
    shop?.address ? `<div>${esc(shop.address)}</div>` : "",
    shop?.phone ? `<div>${esc(o.t("receipt.tel"))}: ${ltr(shop.phone)}</div>` : "",
    tax(shop?.taxId1Label, shop?.taxId1Value),
    tax(shop?.taxId2Label, shop?.taxId2Value),
  ].join("");
  const name = esc(shop?.name || o.slip.shopName || "Blink POS");
  const title = esc(o.t("history.return.slip.title"));
  if (!sheet) {
    return `<div class="pd-center">${logo}<div class="pd-title">${name}</div><div class="pd-small pd-avoid">${lines}</div>
<div class="pd-title">${title}</div></div>`;
  }
  return `<div class="pd-head pd-avoid"><div>${logo}<div class="pd-title">${name}</div><div class="pd-small">${lines}</div></div>
<div class="pd-end"><div class="pd-doc-title">${title}</div></div></div>`;
}

const row = (label: string, value: string, cls = "") => `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;

/** The facts under the header: original receipt and date, return date, who, why. */
function facts(o: ReturnSlipOptions): string {
  const { slip, t } = o;
  return [
    row(t("history.return.slip.receipt"), ltr("#" + slip.receiptNo)),
    row(t("history.return.slip.saleDate"), ltr(formatDateTime(slip.saleDate))),
    row(t("history.return.slip.returnDate"), ltr(formatDateTime(slip.returnedAt))),
    slip.customerName ? row(t("receipt.customer"), isolate(slip.customerName)) : "",
    slip.staffName ? row(t("history.return.slip.staff"), isolate(slip.staffName)) : "",
    row(t("history.return.slip.reason"), isolate(slip.reasonLabel)),
    slip.note ? `<div class="pd-small pd-wrap">${esc(slip.note)}</div>` : "",
  ].join("\n");
}

function totals(o: ReturnSlipOptions): string {
  const { slip, t, money } = o;
  return [
    row(t("history.return.slip.value"), isolate(money(slip.amount)), "pd-total"),
    slip.refundCash > 0 ? row(t("history.return.backInCash"), isolate(money(slip.refundCash)), "pd-bold") : "",
    slip.refundCredit > 0 ? row(t("history.return.removedFromDebt"), isolate(money(slip.refundCredit)), "pd-bold") : "",
    slip.refundCash <= 0 && slip.refundCredit <= 0 ? `<div class="pd-small">${esc(t("history.return.nothingToRefund"))}</div>` : "",
    `<div class="pd-small">${esc(slip.restock ? t("history.return.slip.restocked") : t("history.return.slip.notRestocked"))}</div>`,
  ].join("\n");
}

function thermalBody(o: ReturnSlipOptions): string {
  const items = o.slip.lines
    .map(
      (l) => `<div class="pd-item"><div class="pd-item-name">${esc(l.title)}</div>
<div class="pd-row"><span class="pd-small">${isolate(`${l.quantity}${unitSuffix(l.unit)} x ${o.money(l.unitPrice)}`)}</span><span class="pd-bold">${isolate(o.money(l.amount))}</span></div></div>`
    )
    .join("");
  return `${header(o, false)}
<div class="pd-sep"></div>
${facts(o)}
<div class="pd-sep"></div>
${items}
<div class="pd-sep"></div>
${totals(o)}`;
}

function sheetBody(o: ReturnSlipOptions): string {
  const rows = o.slip.lines
    .map(
      (l) => `<tr><td>${esc(l.title)}</td><td class="pd-num">${isolate(l.quantity + unitSuffix(l.unit))}</td>
<td class="pd-num">${isolate(o.money(l.unitPrice))}</td><td class="pd-num pd-bold">${isolate(o.money(l.amount))}</td></tr>`
    )
    .join("");
  return `${header(o, true)}<div class="pd-block pd-avoid">${facts(o)}</div>
<table><thead><tr><th>${esc(o.t("receipt.item"))}</th><th class="pd-num">${esc(o.t("receipt.qty"))}</th>
<th class="pd-num">${esc(o.t("receipt.price"))}</th><th class="pd-num">${esc(o.t("pos.total"))}</th></tr></thead>
<tbody>${rows}</tbody></table>
<div class="pd-totals pd-avoid">
${totals(o)}
</div>`;
}

/** Markup of ONE return slip, laid out for the chosen paper (thermal 58 / 80 mm or a sheet). */
export function returnSlipBody(o: ReturnSlipOptions): string {
  return isThermal(o.paper) ? thermalBody(o) : sheetBody(o);
}
