import { esc, isolate, ltr } from "../html";
import type { TFn } from "./types";

/** Everything pre-formatted: the template only lays it out. */
export interface StatementModel {
  t: TFn;
  shop: { name: string | null; address: string | null; phone: string | null; email: string | null; logo: string | null };
  showLogo: boolean;
  dateText: string;
  rangeText: string | null;
  customer: { name: string; phone: string | null; address: string | null };
  balanceDue: string;
  overdueText: string | null;
  opening: string;
  lines: Array<{ date: string; description: string; charge: string; credit: string; balance: string }>;
  closing: { charge: string; credit: string; balance: string } | null;
  unpaid: Array<{ description: string; date: string; due: string; amount: string; overdue: boolean }>;
}

/** Customer account statement (A4/A5). */
export function statementBody(m: StatementModel): string {
  const { t } = m;
  const lines = m.lines
    .map(
      (l) => `<tr><td>${ltr(l.date)}</td><td>${isolate(l.description)}</td>
<td class="pd-num">${l.charge ? isolate(l.charge) : ""}</td><td class="pd-num">${l.credit ? isolate(l.credit) : ""}</td>
<td class="pd-num">${isolate(l.balance)}</td></tr>`
    )
    .join("");
  const unpaid = m.unpaid.length
    ? `<div class="pd-block"><div class="pd-bold" style="margin-bottom:1.5mm">${esc(t("debts.unpaidItems"))}</div>
<table><tbody>${m.unpaid
        .map(
          (e) => `<tr${e.overdue ? ' class="pd-bold"' : ""}><td>${isolate(e.description)}</td><td>${ltr(e.date)}</td>
<td>${isolate(e.due)}</td><td class="pd-num">${isolate(e.amount)}</td></tr>`
        )
        .join("")}</tbody></table></div>`
    : "";
  return `<div class="pd-head pd-avoid"><div>
${m.showLogo && m.shop.logo ? `<img class="pd-logo" src="${esc(m.shop.logo)}" alt="">` : ""}
<div class="pd-title">${esc(m.shop.name || "Blink POS")}</div>
<div class="pd-small">${m.shop.address ? `<div>${esc(m.shop.address)}</div>` : ""}${m.shop.phone ? `<div>${ltr(m.shop.phone)}</div>` : ""}${m.shop.email ? `<div>${ltr(m.shop.email)}</div>` : ""}</div></div>
<div class="pd-end"><div class="pd-doc-title">${esc(t("debts.statementTitle"))}</div><div>${isolate(m.dateText)}</div>
${m.rangeText ? `<div>${ltr(m.rangeText)}</div>` : ""}</div></div>
<div class="pd-row pd-block pd-avoid" style="align-items:flex-start"><div>
<div class="pd-small">${esc(t("debts.statementFor"))}</div><div class="pd-bold">${isolate(m.customer.name)}</div>
${m.customer.phone ? `<div>${ltr(m.customer.phone)}</div>` : ""}${m.customer.address ? `<div>${esc(m.customer.address)}</div>` : ""}</div>
<div class="pd-end" style="white-space:normal"><div class="pd-small">${esc(t("debts.balanceDue"))}</div>
<div style="font-size:1.7em;font-weight:700">${isolate(m.balanceDue)}</div>
${m.overdueText ? `<div class="pd-bold">${esc(m.overdueText)}</div>` : ""}</div></div>
<table><thead><tr><th>${esc(t("debts.date"))}</th><th>${esc(t("debts.description"))}</th>
<th class="pd-num">${esc(t("debts.charge"))}</th><th class="pd-num">${esc(t("debts.paid"))}</th><th class="pd-num">${esc(t("customers.balance"))}</th></tr></thead>
<tbody><tr><td></td><td><i>${esc(t("debts.openingBalance"))}</i></td><td></td><td></td><td class="pd-num">${isolate(m.opening)}</td></tr>
${lines}
${m.closing ? `<tr class="pd-bold"><td></td><td>${esc(t("debts.closingBalance"))}</td><td class="pd-num">${isolate(m.closing.charge)}</td><td class="pd-num">${isolate(m.closing.credit)}</td><td class="pd-num">${isolate(m.closing.balance)}</td></tr>` : ""}
</tbody></table>${unpaid}
<div class="pd-foot pd-avoid" style="text-align:start">${esc(t("debts.statementFooter"))}</div>`;
}
