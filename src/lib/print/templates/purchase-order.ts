import { esc, isolate, ltr } from "../html";
import type { ShopHeader, TFn } from "./types";

export interface PurchaseOrderModel {
  t: TFn;
  shop: ShopHeader | null;
  showLogo: boolean;
  orderNo: string;
  orderDate: string;
  expectedDate: string | null;
  status: string;
  notes: string | null;
  items: Array<{ name: string; quantity: string; cost: string; total: string }>;
  totalCost: string;
}

/** Purchase order sheet (A4/A5). */
export function purchaseOrderBody(m: PurchaseOrderModel): string {
  const { t } = m;
  const rows = m.items
    .map(
      (i) => `<tr><td>${isolate(i.name)}</td><td class="pd-num">${isolate(i.quantity)}</td>
<td class="pd-num">${isolate(i.cost)}</td><td class="pd-num pd-bold">${isolate(i.total)}</td></tr>`
    )
    .join("");
  return `<div class="pd-head pd-avoid"><div>
${m.showLogo && m.shop?.logoUrl ? `<img class="pd-logo" src="${esc(m.shop.logoUrl)}" alt="">` : ""}
<div class="pd-title">${esc(m.shop?.name || "Blink POS")}</div>
<div class="pd-small">${m.shop?.address ? `<div>${esc(m.shop.address)}</div>` : ""}${m.shop?.phone ? `<div>${ltr(m.shop.phone)}</div>` : ""}</div></div>
<div class="pd-end"><div class="pd-doc-title">${esc(t("po.order"))} ${ltr("#" + m.orderNo)}</div>
<div>${esc(t("po.orderDate"))}: ${isolate(m.orderDate)}</div>
${m.expectedDate ? `<div>${esc(t("po.expectedDelivery"))}: ${isolate(m.expectedDate)}</div>` : ""}
<div>${esc(t("po.status"))}: ${esc(m.status)}</div></div></div>
<table style="margin-top:4mm"><thead><tr><th>${esc(t("po.item"))}</th><th class="pd-num">${esc(t("po.quantity"))}</th>
<th class="pd-num">${esc(t("po.costPrice"))}</th><th class="pd-num">${esc(t("po.total"))}</th></tr></thead><tbody>${rows}</tbody></table>
<div class="pd-totals pd-avoid"><div class="pd-row pd-total"><span>${esc(t("po.totalCost"))}</span><span>${isolate(m.totalCost)}</span></div></div>
${m.notes ? `<div class="pd-block pd-avoid pd-wrap">${esc(m.notes)}</div>` : ""}`;
}
