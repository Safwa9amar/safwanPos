import { esc, isolate, ltr } from "../html";
import type { TFn } from "./types";

export interface RepairTicketModel {
  t: TFn;
  shop: { name: string | null; address: string | null; phone: string | null; logoUrl: string | null; invoiceFooter: string | null } | null;
  showLogo: boolean;
  showFooter: boolean;
  ticket: string;
  /** Set while the ticket has only a provisional reference (made without internet): printed under the barcode. */
  provisionalNote?: string;
  /** Rendered barcode (`<svg>` markup), already drawn by the on-screen preview. */
  barcodeSvg: string;
  receivedAt: string;
  boxNumber: number | null;
  customerName: string;
  customerPhone: string;
  deviceModel: string;
  imei: string | null;
  reportedProblem: string;
  deviceCondition: string | null;
  accessories: string | null;
  estimate: string | null;
  deposit: string | null;
  warranty: string;
  collected: null | {
    on: string | null;
    total: string;
    paid: string;
    onAccount: string | null;
    warrantyUntil: string | null;
  };
}

/** Repair intake ticket for a thermal roll. */
export function repairTicketBody(m: RepairTicketModel): string {
  const { t } = m;
  const row = (label: string, value: string, cls = "") =>
    `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;
  const block = (label: string, value: string) =>
    `<div class="pd-avoid" style="margin-top:.6mm"><b>${esc(label)}: </b><span class="pd-wrap">${esc(value)}</span></div>`;
  const sep = `<div class="pd-sep"></div>`;
  return `<div class="pd-center">
${m.showLogo && m.shop?.logoUrl ? `<img class="pd-logo" src="${esc(m.shop.logoUrl)}" alt="">` : ""}
<div class="pd-title">${esc(m.shop?.name || "Blink POS")}</div>
${m.shop?.address ? `<div class="pd-small">${esc(m.shop.address)}</div>` : ""}
${m.shop?.phone ? `<div class="pd-small">${ltr(m.shop.phone)}</div>` : ""}</div>
${sep}
<div class="pd-center pd-small">${esc(t("repairPrint.repairTicket"))}</div>
<div class="pd-center" style="font-size:1.9em;font-weight:700">${ltr(m.ticket)}</div>
<div class="pd-center" dir="ltr">${m.barcodeSvg}</div>
${m.provisionalNote ? `<div class="pd-center pd-small pd-wrap" style="font-weight:700">${esc(m.provisionalNote)}</div>` : ""}
${row(t("repairPrint.received"), ltr(m.receivedAt))}
${m.boxNumber !== null ? row(t("repairPrint.box"), ltr("#" + m.boxNumber)) : ""}
${sep}
${row(t("repairPrint.customer"), isolate(m.customerName))}
${row(t("repairPrint.phone"), ltr(m.customerPhone))}
${sep}
${row(t("repairPrint.device"), isolate(m.deviceModel))}
${m.imei ? row(t("repairPrint.imei"), ltr(m.imei)) : ""}
${block(t("repairPrint.problem"), m.reportedProblem)}
${m.deviceCondition ? block(t("repairPrint.condition"), m.deviceCondition) : ""}
${m.accessories ? block(t("repairPrint.accessories"), m.accessories) : ""}
${sep}
${m.estimate ? row(t("repairPrint.estimate"), isolate(m.estimate)) : ""}
${m.deposit ? row(t("repairPrint.deposit"), isolate(m.deposit)) : ""}
${row(t("repairPrint.warranty"), isolate(m.warranty))}
${
  m.collected
    ? `${sep}<div class="pd-bold">${esc(t("repairPrint.collected"))}</div>
${m.collected.on ? row(t("repairPrint.collectedOn"), ltr(m.collected.on)) : ""}
${row(t("repairPrint.total"), isolate(m.collected.total), "pd-bold")}
${row(t("repairPrint.paid"), isolate(m.collected.paid))}
${m.collected.onAccount ? row(t("repairPrint.onAccount"), isolate(m.collected.onAccount)) : ""}
${m.collected.warrantyUntil ? row(t("repairPrint.warrantyUntil"), ltr(m.collected.warrantyUntil)) : ""}`
    : ""
}
${sep}
<div class="pd-center pd-small pd-wrap">${esc(t("repairPrint.terms"))}</div>
${m.showFooter && m.shop?.invoiceFooter ? `<div class="pd-center pd-small pd-wrap" style="margin-top:1mm">${esc(m.shop.invoiceFooter)}</div>` : ""}`;
}

export interface LabelModel {
  /** Big first line (ticket number / product price). */
  headline: string;
  headlineEnd?: string;
  barcodeSvg: string;
  lines: string[];
}

/** 50 x 30 mm sticker: headline, barcode, a few short lines. */
export function stickerBody(m: LabelModel): string {
  return `<div style="display:flex;flex-direction:column;height:100%;justify-content:space-between">
<div class="pd-row" style="font-weight:700"><span style="font-size:13px">${ltr(m.headline)}</span>${m.headlineEnd ? `<span style="font-size:10px">${ltr(m.headlineEnd)}</span>` : ""}</div>
<div class="pd-center" dir="ltr" style="line-height:0">${m.barcodeSvg}</div>
<div style="font-size:8px;line-height:1.15">${m.lines.map((l, i) => `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${i === 0 ? "font-weight:600" : ""}">${isolate(l)}</div>`).join("")}</div>
</div>`;
}
