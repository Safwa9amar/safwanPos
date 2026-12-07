import type { CashSummary } from "@/lib/cash-session";
import { esc, formatDateTime, isolate, ltr } from "../html";
import { isThermal, type PaperInput } from "../paper";
import type { TFn } from "./types";

/** What the end-of-day report prints. Everything the till knows about one closed (or still open) drawer session. */
export interface CashSessionPrint {
  openedAt: string;
  closedAt: string | null;
  openedBy: string | null;
  closedBy: string | null;
  till: { code: number | null; name: string | null } | null;
  openNote: string | null;
  closeNote: string | null;
  summary: CashSummary;
  countedCash: number | null;
  /** counted - expected. */
  difference: number | null;
  movements: Array<{ kind: "in" | "out"; amount: number; reason: string; note: string | null; createdAt: string }>;
}

export interface CashSessionOptions {
  data: CashSessionPrint;
  shopName: string | null;
  lang: string;
  t: TFn;
  money: (n: number) => string;
  paper: PaperInput;
}

export const cashSessionTitle = (data: CashSessionPrint, t: TFn): string => `${t("cash.report.title")} ${formatDateTime(data.openedAt, false)}`;

const row = (label: string, value: string, cls = "") => `<div class="pd-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;

/** The drawer report: thermal 58 / 80 mm roll or A4 sheet (a centred column). */
export function cashSessionBody(o: CashSessionOptions): string {
  const { data: d, t, money } = o;
  const s = d.summary;
  const tillText = d.till ? [d.till.code != null ? `#${d.till.code}` : null, d.till.name].filter(Boolean).join(" ") : "";
  const diff = d.difference;
  const diffLabel = diff === null ? "" : diff === 0 ? t("cash.diff.ok") : diff > 0 ? t("cash.diff.surplus") : t("cash.diff.shortage");

  const moves = d.movements.length
    ? `<hr class="pd-sep"><div class="pd-bold pd-small">${esc(t("cash.report.movements"))}</div>${d.movements
        .map((m) => {
          const label = `${ltr(formatDateTime(m.createdAt))} ${esc(t(`cash.reason.${m.reason}`))}${m.note ? ` - ${esc(m.note)}` : ""}`;
          return `<div class="pd-row pd-small"><span>${label}</span><span>${isolate(`${m.kind === "in" ? "+" : "-"}${money(m.amount)}`)}</span></div>`;
        })
        .join("")}`
    : "";

  const inner = `<div class="pd-center"><div class="pd-title">${esc(o.shopName || "Blink POS")}</div>
<div class="pd-small">${esc(t("cash.report.title"))}</div></div><hr class="pd-sep">
${tillText ? row(t("cash.report.till"), isolate(tillText)) : ""}
${row(t("cash.report.openedAt"), ltr(formatDateTime(d.openedAt)))}
${d.closedAt ? row(t("cash.report.closedAt"), ltr(formatDateTime(d.closedAt))) : ""}
${d.openedBy ? row(t("cash.report.openedBy"), isolate(d.openedBy)) : ""}
${d.closedBy ? row(t("cash.report.closedBy"), isolate(d.closedBy)) : ""}
<hr class="pd-sep">
${row(t("cash.row.opening"), isolate(money(s.opening_float)))}
${row(t("cash.row.cashSales", { count: s.cash_sales_count }), isolate(money(s.cash_sales)))}
${row(t("cash.row.deposits"), isolate(money(s.credit_deposits)))}
${row(t("cash.row.debtPayments"), isolate(money(s.debt_payments)))}
${row(t("cash.row.cashIn"), isolate(money(s.cash_in)))}
${row(t("cash.row.cashOut"), isolate(money(-s.cash_out)))}
${row(t("cash.row.refunds"), isolate(money(-s.refunds_cash)))}
<hr class="pd-sep pd-solid">
${row(t("cash.row.expected"), isolate(money(s.expected_cash)), "pd-total")}
${d.countedCash !== null ? row(t("cash.row.counted"), isolate(money(d.countedCash)), "pd-bold") : ""}
${diff !== null ? row(`${t("cash.row.difference")} - ${diffLabel}`, isolate(`${diff > 0 ? "+" : ""}${money(diff)}`), "pd-bold") : ""}
<hr class="pd-sep">
${row(t("cash.row.salesCount"), ltr(String(s.sales_count)), "pd-small")}
${row(t("cash.row.cardSales"), isolate(money(s.card_sales)), "pd-small")}
${row(t("cash.row.creditSales"), isolate(money(s.credit_sales)), "pd-small")}
${moves}
${d.openNote ? `<hr class="pd-sep"><div class="pd-small pd-wrap">${esc(d.openNote)}</div>` : ""}
${d.closeNote ? `<hr class="pd-sep"><div class="pd-small pd-wrap">${esc(d.closeNote)}</div>` : ""}`;

  return isThermal(o.paper) ? inner : `<div style="max-width:120mm;margin:0 auto">${inner}</div>`;
}
