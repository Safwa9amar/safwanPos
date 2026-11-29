/*
 * Blink Cash (dues) and earnings: wire types of the SAME endpoints the Blink
 * merchant app calls, plus the pure helpers the POS screens share (dues
 * breakdown, payment-method filtering, status mapping, period filters).
 * Mirrors `~/blink/hooks/use-merchant-{dues,earnings}.ts`.
 */
import { roundMoney } from "@/lib/money";

// ─── Wire types ─────────────────────────────────────────────────────────

export type DuesRowStatus = "completed" | "cancelled" | "pending" | "review" | "reversed";

export interface ApiStoreDues {
  store_id: string;
  store_name: string;
  total_profit: number;
  dues_payable: number;
  fees: number;
}

export interface ApiDuesPayment {
  id: string;
  store_id: string | null;
  store_name: string | null;
  amount: number;
  fees: number;
  method: string;
  status: DuesRowStatus;
  rejected_reason?: string | null;
  created_at: string;
}

export interface ApiDues {
  total_dues: number;
  /** A fraction of sales (0.05 = 5%). */
  commission_rate: number;
  stores: ApiStoreDues[];
  payments: ApiDuesPayment[];
}

export type GatewayMethodId = "edahabia" | "cib" | "card";

export interface ApiPaymentMethod {
  id: GatewayMethodId;
  provider: string;
  label: string;
  test_mode: boolean;
  min_amount: number | null;
  currency: string;
  dzd_rate: number | null;
}

export interface ApiCheckout {
  payment_id: string;
  provider: string;
  method: GatewayMethodId;
  checkout_url: string;
  return_url: string;
  expires_at: string | null;
}

export interface ApiPayDuesResponse {
  payment: ApiDuesPayment;
  checkout?: ApiCheckout | null;
}

export type OnlinePaymentStatus = "pending" | "paid" | "failed" | "canceled" | "expired";

export interface ApiPayment {
  id: string;
  purpose: "wallet_topup" | "agent_dues" | "merchant_dues";
  ref_id: string;
  provider: string;
  method: string;
  amount: number;
  currency: string;
  base_amount: number | null;
  status: OnlinePaymentStatus;
  failure_reason: string | null;
  paid_at: string | null;
  expires_at: string | null;
  created_at: string;
  checkout_url: string | null;
  test_mode: boolean;
}

export type OperationType = "sale" | "bonus" | "dues" | "refund";
export type OperationStatus = "completed" | "pending" | "cancelled";

export interface ApiOperation {
  id: string;
  type: OperationType;
  reference: string | null;
  store_id: string | null;
  store_name: string | null;
  created_at: string;
  amount: number;
  status: OperationStatus;
}

export interface ApiBreakdown {
  total: number;
  details: { key: string; amount: number }[];
}

export interface ApiInStore {
  revenue: number;
  sales_count: number;
  avg_ticket: number;
}

export interface ApiEarnings {
  in_store: ApiInStore;
  net_income: number;
  sales_count: number;
  gross_income: ApiBreakdown;
  commissions_taxes: ApiBreakdown;
  operations: ApiOperation[];
}

export type EarningsPeriod = "today" | "this_week" | "this_month" | "this_year" | "custom";
export const EARNINGS_PERIODS: EarningsPeriod[] = [
  "today",
  "this_week",
  "this_month",
  "this_year",
  "custom",
];

// ─── View models ────────────────────────────────────────────────────────

export interface StoreDues {
  storeId: string;
  storeName: string;
  totalProfit: number;
  duesPayable: number;
  fees: number;
}

export type DuesTxStatus = "completed" | "cancelled" | "pending" | "review" | "reversed";

export interface DuesTransaction {
  id: string;
  /** Always positive: dues payments are shown as outflows by the screens. */
  amount: number;
  fees: number;
  /** `amount + fees`: what the merchant pays in total. */
  total: number;
  method: string;
  status: DuesTxStatus;
  rejectedReason: string | null;
  storeId: string | null;
  storeName: string | null;
  createdAt: string;
}

export interface DuesOverview {
  totalDues: number;
  /** Commission as a percentage (5 = 5%). */
  commissionPercent: number;
  stores: StoreDues[];
  transactions: DuesTransaction[];
}

export function toStoreDues(s: ApiStoreDues): StoreDues {
  return {
    storeId: s.store_id,
    storeName: s.store_name,
    totalProfit: s.total_profit,
    duesPayable: s.dues_payable,
    fees: s.fees,
  };
}

export function toDuesTransaction(p: ApiDuesPayment): DuesTransaction {
  const amount = Math.abs(p.amount);
  const fees = p.fees ?? 0;
  return {
    id: p.id,
    amount,
    fees,
    total: roundMoney(amount + fees),
    method: p.method,
    status: p.status,
    rejectedReason: p.rejected_reason ?? null,
    storeId: p.store_id,
    storeName: p.store_name,
    createdAt: p.created_at,
  };
}

/** The server sends a fraction; tolerate an already-percent value. */
export function commissionPercent(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  const pct = rate <= 1 ? rate * 100 : rate;
  return Math.round(pct * 100) / 100;
}

export function toDuesOverview(d: ApiDues): DuesOverview {
  return {
    totalDues: d.total_dues,
    commissionPercent: commissionPercent(d.commission_rate),
    stores: d.stores.map(toStoreDues),
    transactions: d.payments.map(toDuesTransaction),
  };
}

/** Short, human-friendly payment reference (the id is a UUID). */
export const duesPaymentRef = (id: string) => id.slice(0, 8).toUpperCase();

/** Pending / under-review rows wait for Blink finance. */
export const isAwaitingConfirmation = (status: DuesTxStatus) =>
  status === "pending" || status === "review";

export type StatusTone = "success" | "warning" | "destructive";

/** Chip tone of a dues row (the app: green completed, red cancelled/reversed, amber otherwise). */
export function duesStatusTone(status: DuesTxStatus): StatusTone {
  if (status === "completed") return "success";
  if (status === "cancelled" || status === "reversed") return "destructive";
  return "warning";
}

// ─── Transactions: period filter (as in the app) ────────────────────────

export type TxPeriod = "all" | "today" | "week" | "month";
export const TX_PERIODS: TxPeriod[] = ["all", "today", "week", "month"];

const DAY = 24 * 60 * 60 * 1000;

/** Rolling windows like the app: 24 h, 7 days, 30 days. Rows with a bad date are kept. */
export function filterByPeriod(
  txs: DuesTransaction[],
  period: TxPeriod,
  now: number = Date.now()
): DuesTransaction[] {
  if (period === "all") return txs;
  const span = period === "today" ? DAY : period === "week" ? 7 * DAY : 30 * DAY;
  const cutoff = now - span;
  return txs.filter((tx) => {
    const t = Date.parse(tx.createdAt);
    return Number.isNaN(t) ? true : t >= cutoff;
  });
}

// ─── Pay dues ───────────────────────────────────────────────────────────

/** Minimum payment (DZD), as in the app. A smaller balance can be settled in full. */
export const MIN_DUES_PAYMENT = 1000;
/** Same cap as the app (`MAX_TRANSACTION_AMOUNT`). */
export const MAX_TRANSACTION_AMOUNT = 10_000_000;
export const QUICK_AMOUNTS = [500, 1000, 2000, 5000];

/** Default manual dues methods (blink-server `blink-cash-settings`), settled outside the app. */
export const MANUAL_DUES_METHODS = ["cash_office", "ccp", "baridimob"] as const;

export const isGatewayMethodId = (id: string): id is GatewayMethodId =>
  id === "edahabia" || id === "cib" || id === "card";

export interface ManualMethod {
  id: string;
  label: string;
}

export type PayMethodChoice =
  | { kind: "online"; id: GatewayMethodId; label: string; method: ApiPaymentMethod }
  | { kind: "manual"; id: string; label: string };

/**
 * The methods the app offers: every enabled online gateway (`GET
 * /payments/methods`) plus the manual methods, minus any manual entry that
 * shares a gateway id (the server would pay it online).
 */
export function availableMethods(
  online: ApiPaymentMethod[],
  manual: ManualMethod[],
  onlineLabel: (m: ApiPaymentMethod) => string
): { online: PayMethodChoice[]; manual: PayMethodChoice[] } {
  const onlineIds = new Set(online.map((m) => m.id));
  return {
    online: online.map((m) => ({
      kind: "online" as const,
      id: m.id,
      label: onlineLabel(m),
      method: m,
    })),
    manual: manual
      .filter((m) => !isGatewayMethodId(m.id) && !onlineIds.has(m.id as GatewayMethodId))
      .map((m) => ({ kind: "manual" as const, id: m.id, label: m.label })),
  };
}

/** An online method shows disabled when the amount is under its provider floor. */
export function belowMethodMin(method: ApiPaymentMethod, amount: number): boolean {
  return method.min_amount != null && amount < method.min_amount;
}

/** Parses the amount field: digits and one separator, at most 2 decimals. */
export function sanitizeAmountInput(raw: string): string {
  const [whole, ...rest] = raw
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

export function parseAmount(raw: string): number {
  return roundMoney(parseFloat(raw) || 0);
}

export type AmountIssue = "empty" | "below_min" | "above_max" | "exceeds_dues";

export interface AmountCheck {
  ok: boolean;
  issue: AmountIssue | null;
  minAmount: number;
}

/** The app's amount rules: > 0, ≥ min(1000, outstanding), ≤ cap, ≤ outstanding. */
export function checkPayAmount(amount: number, outstanding: number): AmountCheck {
  const minAmount = Math.min(MIN_DUES_PAYMENT, outstanding);
  let issue: AmountIssue | null = null;
  if (!(amount > 0)) issue = "empty";
  else if (amount > outstanding + 0.005) issue = "exceeds_dues";
  else if (amount < minAmount) issue = "below_min";
  else if (amount > MAX_TRANSACTION_AMOUNT) issue = "above_max";
  return { ok: issue === null, issue, minAmount };
}

/** Pre-filled amount: the outstanding dues capped at 5000, like the app. */
export function defaultPayAmount(outstanding: number): number {
  return roundMoney(Math.min(5000, Math.max(0, outstanding)));
}

export type PayFailureReason =
  | "invalid_pin"
  | "pin_locked"
  | "pin_not_set_up"
  | "exceeds"
  | "method_unavailable"
  | "forbidden"
  | "error";

export interface PayFailure {
  reason: PayFailureReason;
  /** Minutes left on a PIN lock. */
  minutes?: number;
  /** Server message (shown for `error`). */
  message?: string;
}

interface ErrorLike {
  name?: string;
  status?: number;
  code?: string;
  message?: string;
  body?: Record<string, unknown>;
}

/** Maps a blink-server error from `POST /merchant/dues/pay` to what the form shows. */
export function classifyPayError(e: unknown): PayFailure {
  const err = (e ?? {}) as ErrorLike;
  const code = err.code ?? (typeof err.body?.code === "string" ? err.body.code : undefined);
  const message = err.message;
  if (err.name === "AuthError") return { reason: "forbidden" };
  if (code === "pin_locked") {
    const retry = typeof err.body?.retry_after === "number" ? err.body.retry_after : 0;
    return { reason: "pin_locked", minutes: Math.max(1, Math.ceil(retry / 60)) };
  }
  if (code === "method_unavailable") return { reason: "method_unavailable", message };
  // A 403 with no code is a wrong PIN.
  if (err.status === 403 && code === undefined) return { reason: "invalid_pin" };
  if (err.status === 400 && /pin not set up/i.test(message ?? "")) return { reason: "pin_not_set_up" };
  if (err.status === 400 && /exceeds outstanding/i.test(message ?? "")) return { reason: "exceeds" };
  return { reason: "error", message };
}

// ─── Online payment status ──────────────────────────────────────────────

export const POLL_MS = 2000;
export const POLL_CAP_MS = 3 * 60 * 1000;

export const isSettledPayment = (status: OnlinePaymentStatus) => status !== "pending";
export const isBadPayment = (status: OnlinePaymentStatus) =>
  status === "failed" || status === "canceled" || status === "expired";

export function paymentTone(status: OnlinePaymentStatus): StatusTone {
  if (status === "paid") return "success";
  if (status === "pending") return "warning";
  return "destructive";
}

/** Keep polling while pending and inside the 3-minute window. */
export function shouldPoll(
  status: OnlinePaymentStatus | undefined,
  startedAt: number,
  now: number = Date.now()
): boolean {
  if (status && status !== "pending") return false;
  return now - startedAt < POLL_CAP_MS;
}

// ─── Earnings ───────────────────────────────────────────────────────────

export type OpTypeFilter = "all" | OperationType;
export type OpStatusFilter = "all" | OperationStatus;
export const OP_TYPE_FILTERS: OpTypeFilter[] = ["all", "sale", "bonus", "dues", "refund"];
export const OP_STATUS_FILTERS: OpStatusFilter[] = ["all", "completed", "pending", "cancelled"];

export interface EarningsQuery {
  period: EarningsPeriod;
  /** Inclusive custom range, `YYYY-MM-DD`. */
  from?: string;
  to?: string;
  /** `all` or a store id. */
  scope: string;
}

const startOfDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
};

/**
 * Query params of `GET /merchant/earnings`. The server range is [from, to), so
 * a custom range sends the start of the day AFTER the chosen end.
 */
export function earningsParams(q: EarningsQuery): Record<string, string> {
  const params: Record<string, string> = { period: q.period };
  if (q.period === "custom" && q.from && q.to) {
    const to = startOfDay(q.to);
    to.setDate(to.getDate() + 1);
    params.from = startOfDay(q.from).toISOString();
    params.to = to.toISOString();
  }
  if (q.scope && q.scope !== "all") params.store_id = q.scope;
  return params;
}

/** Search (reference / store / id) + status + type, as the app's operations list. */
export function filterOperations(
  ops: ApiOperation[],
  opts: { type: OpTypeFilter; status: OpStatusFilter; query: string }
): ApiOperation[] {
  const q = opts.query.trim().toLowerCase();
  return ops.filter((op) => {
    if (opts.type !== "all" && op.type !== opts.type) return false;
    if (opts.status !== "all" && op.status !== opts.status) return false;
    if (!q) return true;
    return (
      (op.reference ?? "").toLowerCase().includes(q) ||
      (op.store_name ?? "").toLowerCase().includes(q) ||
      op.id.toLowerCase().includes(q)
    );
  });
}

export const operationTone = (status: OperationStatus): StatusTone =>
  status === "completed" ? "success" : status === "cancelled" ? "destructive" : "warning";

/** Totals of the visible rows (money in / out / net), as the app's list footer. */
export function operationTotals(ops: ApiOperation[]): { credit: number; debit: number; net: number } {
  let credit = 0;
  let debit = 0;
  for (const op of ops) {
    if (op.amount >= 0) credit += op.amount;
    else debit += -op.amount;
  }
  return { credit: roundMoney(credit), debit: roundMoney(debit), net: roundMoney(credit - debit) };
}

// ─── Earnings: URL state (period / range / scope live in the query string) ──

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads `?period&from&to&scope`; anything invalid falls back to this month / all stores. */
export function parseEarningsSearch(sp: Record<string, string | string[] | undefined>): EarningsQuery {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const p = one("period") as EarningsPeriod | undefined;
  const period = p && EARNINGS_PERIODS.includes(p) ? p : "this_month";
  const from = one("from");
  const to = one("to");
  const scope = one("scope") || "all";
  if (period === "custom" && from && to && DATE_RE.test(from) && DATE_RE.test(to)) {
    return from <= to ? { period, from, to, scope } : { period, from: to, to: from, scope };
  }
  // A custom period without a valid range is meaningless: use the default.
  return { period: period === "custom" ? "this_month" : period, scope };
}

/** Inverse of {@link parseEarningsSearch}; omits defaults. */
export function earningsSearchString(q: EarningsQuery): string {
  const sp = new URLSearchParams();
  if (q.period !== "this_month") sp.set("period", q.period);
  if (q.period === "custom" && q.from && q.to) {
    sp.set("from", q.from);
    sp.set("to", q.to);
  }
  if (q.scope && q.scope !== "all") sp.set("scope", q.scope);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/** Localised title key + params of an operation row. */
export function operationTitleKey(op: Pick<ApiOperation, "type" | "reference">): {
  key: string;
  params?: { ref: string };
} {
  const ref = op.reference ?? "";
  switch (op.type) {
    case "sale":
      return ref ? { key: "money.earn_title_sale", params: { ref } } : { key: "money.earn_title_sale_no_ref" };
    case "refund":
      return ref
        ? { key: "money.earn_title_refund", params: { ref } }
        : { key: "money.earn_title_refund_no_ref" };
    case "bonus":
      return { key: "money.earn_title_bonus" };
    case "dues":
      return { key: "money.dues_payment" };
  }
}
