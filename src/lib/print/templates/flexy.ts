import { esc, formatDateTime, isolate, ltr } from "../html";
import { isThermal, type PaperInput } from "../paper";
import type { TFn } from "./types";

/** The slice of a Flexy order a ticket needs. */
export interface FlexyTicketOrder {
  id: string;
  kind: "topup" | "voucher";
  operator: string | null;
  phone: string | null;
  voucher_name: string | null;
  voucher_category: string | null;
  quantity: number;
  face_value: number;
  voucher_serial: string | null;
  /** In clear: only passed right after the purchase or after an audited reveal. */
  voucher_key: string | null;
  created_at: string;
}

export interface FlexyTicketOptions {
  order: FlexyTicketOrder;
  shopName: string | null;
  lang: string;
  t: TFn;
  money: (n: number) => string;
  paper: PaperInput;
  /** Card tickets: where / how to redeem (from the catalog category). */
  redeem?: { link: string | null; instructions: string | null } | null;
}

export const flexyTicketTitle = (order: FlexyTicketOrder, t: TFn): string =>
  `${t(order.kind === "topup" ? "flexy.print.topupTitle" : "flexy.print.cardTitle")} #${order.id.slice(0, 8).toUpperCase()}`;

/** Short reference printed on the ticket (first 8 chars of the order uuid, upper-case). */
export const flexyRef = (id: string) => id.slice(0, 8).toUpperCase();

const row = (label: string, value: string, cls = "") =>
  `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;

function head(o: FlexyTicketOptions, title: string): string {
  return `<div class="pd-center"><div class="pd-title">${esc(o.shopName || "Blink POS")}</div><div class="pd-small">${esc(title)}</div></div><hr class="pd-sep">`;
}

/** Roll ticket / sheet for an airtime top-up: number, operator, amount, date, reference. */
function topupBody(o: FlexyTicketOptions): string {
  const { order: x, t, money } = o;
  return `${head(o, t("flexy.print.topupTitle"))}
${row(t("flexy.print.operator"), esc(x.operator ? x.operator.toUpperCase() : "-"))}
${row(t("flexy.print.number"), ltr(x.phone ?? "-"))}
${row(t("flexy.print.amount"), isolate(money(x.face_value)), "pd-total")}
<hr class="pd-sep">
${row(t("flexy.print.date"), ltr(formatDateTime(x.created_at)))}
${row(t("flexy.print.ref"), ltr("#" + flexyRef(x.id)))}
<div class="pd-center pd-small pd-block">${esc(t("flexy.print.topupThanks"))}</div>`;
}

/** A card ticket: name, serial, key (big, monospace), how to redeem. The key IS money: print it once. */
function cardBody(o: FlexyTicketOptions): string {
  const { order: x, t, money } = o;
  const mono = `font-family:ui-monospace,Menlo,Consolas,monospace;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere`;
  const redeem = o.redeem;
  const link = redeem?.link ? `<div class="pd-small pd-wrap">${ltr(redeem.link)}</div>` : "";
  const how = redeem?.instructions ? `<div class="pd-small pd-wrap">${esc(redeem.instructions)}</div>` : "";
  return `${head(o, t("flexy.print.cardTitle"))}
<div class="pd-item"><div class="pd-item-name">${esc(x.voucher_name ?? "-")}</div>
${x.voucher_category ? `<div class="pd-small">${esc(x.voucher_category)}</div>` : ""}</div>
${row(t("flexy.print.value"), isolate(money(x.face_value)))}
${x.voucher_serial ? `<div class="pd-block pd-avoid"><div class="pd-small">${esc(t("flexy.print.serial"))}</div><div class="pd-bold" style="${mono};font-size:1.05em">${esc(x.voucher_serial)}</div></div>` : ""}
${x.voucher_key ? `<div class="pd-block pd-avoid"><div class="pd-small">${esc(t("flexy.print.key"))}</div><div class="pd-stamp" style="${mono};font-size:1.25em;letter-spacing:.04em">${esc(x.voucher_key)}</div></div>` : ""}
${link || how ? `<hr class="pd-sep"><div class="pd-avoid"><div class="pd-bold pd-small">${esc(t("flexy.print.redeem"))}</div>${link}${how}</div>` : ""}
<hr class="pd-sep">
${row(t("flexy.print.date"), ltr(formatDateTime(x.created_at)))}
${row(t("flexy.print.ref"), ltr("#" + flexyRef(x.id)))}
<div class="pd-center pd-small pd-block">${esc(t("flexy.print.cardNote"))}</div>`;
}

export function flexyBody(o: FlexyTicketOptions): string {
  const inner = o.order.kind === "topup" ? topupBody(o) : cardBody(o);
  return isThermal(o.paper) ? inner : `<div style="max-width:90mm;margin:0 auto">${inner}</div>`;
}
