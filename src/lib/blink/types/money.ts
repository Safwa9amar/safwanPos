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
  /** The `/payments/{id}` id of an online (gateway) dues payment; null for manual ones. */
  payment_id?: string | null;
  created_at: string;
}

export interface ApiDues {
  total_dues: number;
  /** A fraction of sales (0.05 = 5%). */
  commission_rate: number;
  stores: ApiStoreDues[];
  payments: ApiDuesPayment[];
  /** All the owner's payment rows; `payments` is only the latest page of them. */
  payments_total?: number;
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
  /** `GET /payments/{id}` id of an online payment (NOT the dues row id); null for manual ones. */
  paymentId: string | null;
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
  /** All payment rows on the server (`transactions` holds only the latest ones); absent in older saved copies. */
  paymentsTotal?: number;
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
    paymentId: p.payment_id ?? null,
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
    ...(typeof d.payments_total === "number" ? { paymentsTotal: d.payments_total } : {}),
  };
}

/** Short, human-friendly payment reference (the id is a UUID). */
export const duesPaymentRef = (id: string) => id.slice(0, 8).toUpperCase();

/** Status page of a still-pending ONLINE dues payment (the gateway settles it), else null. */
export function pendingOnlinePaymentHref(tx: Pick<DuesTransaction, "method" | "status" | "paymentId">): string | null {
  if (tx.status !== "pending" || !tx.paymentId || !isGatewayMethodId(tx.method)) return null;
  return `/blink-cash/payments/${encodeURIComponent(tx.paymentId)}`;
}

/** Manual (settled outside the app) requests still waiting for Blink finance, optionally for one store. */
export function waitingManualRequests(txs: readonly DuesTransaction[], storeId: string | null): DuesTransaction[] {
  return txs.filter(
    (t) =>
      !isGatewayMethodId(t.method) &&
      isAwaitingConfirmation(t.status) &&
      // Like the server: a store-scoped request also counts the account-wide rows (no store).
      (storeId === null || t.storeId == null || t.storeId === storeId)
  );
}

/**
 * `rejected_reason` values the server writes itself (gateway failures / cancellations). Anything else is free text typed by
 * Blink finance when it rejected a manual request.
 */
const KNOWN_REJECTED_REASONS = new Set([
  "provider_error",
  "internal_error",
  "canceled_by_user",
  "canceled_by_staff",
  "expired",
  "canceled",
  "failed",
  "async_payment_failed",
  "amount_mismatch",
]);

/** Translation key of a known internal reason code, or null when it is free text. */
export function rejectedReasonKey(reason: string): string | null {
  return KNOWN_REJECTED_REASONS.has(reason) ? `money.reason_${reason}` : null;
}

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

/**
 * Cleans what was typed or pasted into the amount field to `digits[.dd]`.
 * Arabic-Indic / Eastern-Arabic digits become ASCII, "٫" is a decimal point, spaces / NBSP / "٬" / apostrophes are dropped.
 * "," and "." are told apart: a lone separator (or several of the same kind) followed by exactly 3 digits at the end,
 * with a 1-3 digit head that does not start with 0, is a THOUSANDS separator ("1,500" and "1.500" are 1500, "1.234.567" too);
 * otherwise the LAST separator is the decimal one ("1.500,50" is 1500.50, "12,5" is 12.5). At most 2 decimals are kept.
 */
/** Digits become ASCII, Arabic separators become "." / ",", grouping marks and anything else are dropped. */
function normalizeAmountChars(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, ".")
    .replace(/\u060C/g, ",")
    .replace(/[\s\u00A0\u202F\u2009\u066C'\u2019]/g, "")
    .replace(/[^0-9.,]/g, "");
}

export function sanitizeAmountInput(raw: string): string {
  const s = normalizeAmountChars(raw);
  const seps = [...s.matchAll(/[.,]/g)];
  if (seps.length === 0) return s;
  const parts = s.split(/[.,]/);
  const [head, ...groups] = parts;
  const sameKind = new Set(seps.map((m) => m[0])).size === 1;
  if (sameKind && /^[1-9]\d{0,2}$/.test(head) && groups.every((g) => /^\d{3}$/.test(g))) return parts.join("");
  const frac = parts[parts.length - 1];
  return `${parts.slice(0, -1).join("")}.${frac.slice(0, 2)}`;
}

/**
 * True when `raw` is `prev` plus / minus / with at most one character changed (a keystroke or a
 * backspace); anything bigger is a paste or an autofill.
 */
function isSingleKeystroke(prev: string, raw: string): boolean {
  let p = 0;
  while (p < prev.length && p < raw.length && prev[p] === raw[p]) p++;
  let s = 0;
  while (s < prev.length - p && s < raw.length - p && prev[prev.length - 1 - s] === raw[raw.length - 1 - s]) s++;
  return prev.length - p - s <= 1 && raw.length - p - s <= 1;
}

/**
 * The next value of the amount field after an edit.
 *
 * Digits and separators are normalised first (Arabic-Indic digits, "٫", "،"). A keystroke on a value that already has a
 * decimal point is in "decimal mode": a further separator is ignored, and a digit that would make a third decimal is
 * ignored wherever it was inserted (the previous value stays), so "1.50" never turns into 1500 by typing. The
 * thousands-separator reading ("1.500" = 1500) applies only to a paste (the new value differs from the previous by more
 * than one character) or to a value with no decimal part yet.
 */
export function nextAmountInput(prev: string, raw: string): string {
  if (!isSingleKeystroke(prev, raw) || !prev.includes(".")) return sanitizeAmountInput(raw);
  const norm = normalizeAmountChars(raw);
  const parts = norm.split(/[.,]/);
  if (parts.length === 1) return norm;
  if (parts.length > 2) return prev;
  const [int, frac] = parts;
  if (frac.length > 2) return prev;
  return `${int}.${frac}`;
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
  | "invalid_input"
  | "invalid_pin"
  | "pin_locked"
  | "pin_reset_required"
  | "pin_not_set_up"
  | "exceeds"
  | "payment_pending"
  | "min_amount"
  | "online_min_amount"
  | "method_unavailable"
  | "store_not_found"
  | "gateway_error"
  | "client_ref_conflict"
  | "network"
  | "forbidden"
  | "error";

/** What a failed payment tells the form. Never carries raw server text: the form translates the reason. */
export interface PayFailure {
  reason: PayFailureReason;
  /** Minutes left on a PIN lock. */
  minutes?: number;
  /** Wrong PIN: tries left before the PIN locks. */
  attemptsLeft?: number;
  /** `payment_pending`: what is already waiting for Blink finance, and the outstanding dues. */
  pendingAmount?: number;
  outstanding?: number;
  /** `min_amount` / `online_min_amount`: the smallest allowed amount. */
  limit?: number;
  /** The outcome is unknown (network / server fault): retry with the SAME `client_ref`, the server replays the first answer. */
  retrySafe?: boolean;
}

interface ErrorLike {
  name?: string;
  status?: number;
  code?: string;
  message?: string;
  body?: Record<string, unknown>;
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Maps a blink-server error from `POST /merchant/dues/pay` to what the form shows. */
export function classifyPayError(e: unknown): PayFailure {
  const err = (e ?? {}) as ErrorLike;
  if (err.name === "AuthError") return { reason: "forbidden" };
  // Only Blink's own errors are understood; anything else is an unknown fault whose text is never shown.
  if (err.name !== "BlinkApiError") return { reason: "error", retrySafe: true };
  const code = err.code ?? (typeof err.body?.code === "string" ? err.body.code : undefined);
  const body = err.body ?? {};
  const message = err.message ?? "";
  const status = err.status ?? 0;
  if (status === 0) return { reason: "network", retrySafe: true };
  switch (code) {
    case "pin_locked": {
      const retry = num(body.retry_after) ?? 0;
      return { reason: "pin_locked", minutes: Math.max(1, Math.ceil(retry / 60)) };
    }
    case "pin_reset_required":
      return { reason: "pin_reset_required" };
    case "payment_pending":
      return { reason: "payment_pending", pendingAmount: num(body.pending_amount), outstanding: num(body.outstanding) };
    case "dues_min_amount":
      return { reason: "min_amount", limit: num(body.limit) };
    case "online_min_amount":
      return { reason: "online_min_amount", limit: num(body.limit) };
    case "method_unavailable":
      return { reason: "method_unavailable" };
    case "store_not_found":
      return { reason: "store_not_found" };
    case "exceeds_outstanding":
      return { reason: "exceeds" };
    case "gateway_error":
      return { reason: "gateway_error" };
    // The key belongs to a different request: the form renews it and asks to submit again.
    case "client_ref_conflict":
      return { reason: "client_ref_conflict" };
  }
  // A wrong PIN is a 403 WITHOUT a code; any other coded 403 is a refusal of another kind.
  if (status === 403) return code ? { reason: "forbidden" } : { reason: "invalid_pin", attemptsLeft: num(body.attempts_left) };
  if (status === 400 && /pin not set up/i.test(message)) return { reason: "pin_not_set_up" };
  if (status === 400 && /exceeds outstanding/i.test(message)) return { reason: "exceeds" };
  if (status === 404 && /store not found/i.test(message)) return { reason: "store_not_found" };
  if (status === 502) return { reason: "gateway_error" };
  if (status === 503 || status === 504) return { reason: "network", retrySafe: true };
  return { reason: "error", retrySafe: status >= 500 };
}

/** A fresh idempotency key for one payment attempt (`client_ref`). */
export function newClientRef(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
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
