// Blink Cash wallet of the store owner (wallet role `merchant`): types + pure helpers. No React, no server calls.
// The balance and ledger come from `/pos/flexy/wallet/entries`; a withdrawal is the app's own cash request
// (`/transactions/*`), handed to any Blink Cash agent who scans its QR.
import type { FlexyBalance, WalletEntriesPage, WalletEntry } from "@/lib/blink/types/flexy";

/** A cash request (`transactions` row), the fields the till uses. */
export interface ApiCashTx {
  id: string;
  type: "deposit" | "withdrawal" | string;
  /** pending (QR waiting for an agent) | review | completed | cancelled | reversed */
  status: string;
  method: string | null;
  amount: number;
  fees: number;
  /** What the agent hands over: amount - fees. */
  total: number;
  pending_id: string | null;
  expires_at: string | null;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  /** rider (the owner) | agent | expired | staff | rejected */
  cancel_reason: string | null;
  scanned_at?: string | null;
}

export interface CashSettings {
  min_amount: number;
  max_amount: number;
  quick_amounts: number[];
  withdrawal_fee_rate: number;
  pending_expiry_minutes: number;
  require_pin_for_withdrawal: boolean;
}

export interface CashWalletOverview {
  balance: FlexyBalance;
  entries: WalletEntriesPage;
  /** Withdrawals still waiting for an agent (their QR is live). */
  pending: ApiCashTx[];
  /** null = the settings could not be read (the form then uses its own bounds; the server still decides). */
  settings: CashSettings | null;
  /** false = this Blink server does not offer withdrawals from the till yet. */
  canWithdraw: boolean;
}

export const CASH_POLL_MS = 3000;
export const CASH_PAGE_SIZE = 20;
export const CASH_MIN_FALLBACK = 100;
export const CASH_MAX_FALLBACK = 10_000_000;

export type EntryDirection = "all" | "in" | "out";
export const ENTRY_DIRECTIONS: EntryDirection[] = ["all", "in", "out"];

/** The wallet figures of an entries answer; an older server sends `balance` alone (nothing known to be held). */
export function balanceOf(page: Pick<WalletEntriesPage, "balance" | "held" | "available" | "frozen">): FlexyBalance {
  const held = typeof page.held === "number" ? page.held : 0;
  return {
    balance: page.balance,
    held,
    available: typeof page.available === "number" ? page.available : Math.round((page.balance - held) * 100) / 100,
    frozen: page.frozen === true,
  };
}

/** What the agent's app reads from the QR (same payload as the Blink app's). */
export const withdrawQrPayload = (pendingId: string): string => JSON.stringify({ pending_id: pendingId });

export const isLiveWithdrawal = (tx: Pick<ApiCashTx, "status">): boolean => tx.status === "pending" || tx.status === "review";

/** Whole seconds until `expiresAt` (0 once passed; null when the request has no expiry). */
export function secondsLeft(expiresAt: string | null | undefined, now: number = Date.now()): number | null {
  if (!expiresAt) return null;
  const t = Date.parse(expiresAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t - now) / 1000));
}

/** "04:59" */
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export type WithdrawIssue = "empty" | "below_min" | "above_max" | "exceeds_available";

/** The amount rules the form can check before asking the server (which checks them again, with the daily / monthly limits). */
export function checkWithdrawAmount(amount: number | null, available: number, settings: Pick<CashSettings, "min_amount" | "max_amount"> | null): WithdrawIssue | null {
  if (amount == null || !(amount > 0)) return "empty";
  const min = settings?.min_amount ?? CASH_MIN_FALLBACK;
  const max = settings?.max_amount ?? CASH_MAX_FALLBACK;
  if (amount < min) return "below_min";
  if (amount > max) return "above_max";
  if (amount > available) return "exceeds_available";
  return null;
}

export type WithdrawFailureReason =
  | "invalid_input"
  | "invalid_pin"
  | "pin_locked"
  | "pin_reset_required"
  | "pin_not_set_up"
  | "pin_required"
  | "insufficient_funds"
  | "wallet_frozen"
  | "limit_min"
  | "limit_max"
  | "limit_daily"
  | "limit_monthly"
  | "invalid_amount"
  | "client_ref_conflict"
  | "not_verified"
  | "unavailable"
  | "forbidden"
  | "network"
  | "error";

export interface WithdrawFailure {
  reason: WithdrawFailureReason;
  /** Minutes left on a PIN lock. */
  minutes?: number;
  /** Wrong PIN: tries left before the PIN locks. */
  attemptsLeft?: number;
  /** A limit: its value, and what was already used of it today / this month. */
  limit?: number;
  used?: number;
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

/** Maps a blink-server error from `POST /transactions/withdrawal` to what the form shows. The server's own text is never forwarded. */
export function classifyWithdrawError(e: unknown): WithdrawFailure {
  const err = (e ?? {}) as ErrorLike;
  if (err.name === "AuthError") return { reason: "forbidden" };
  if (err.name !== "BlinkApiError") return { reason: "error", retrySafe: true };
  const body = err.body ?? {};
  const code = err.code ?? (typeof body.code === "string" ? body.code : undefined);
  const status = err.status ?? 0;
  if (status === 0) return { reason: "network", retrySafe: true };
  switch (code) {
    case "pin_locked":
      return { reason: "pin_locked", minutes: Math.max(1, Math.ceil((num(body.retry_after) ?? 0) / 60)) };
    case "pin_reset_required":
      return { reason: "pin_reset_required" };
    case "pin_required":
      return { reason: "pin_required" };
    case "insufficient_funds":
      return { reason: "insufficient_funds" };
    case "wallet_frozen":
      return { reason: "wallet_frozen" };
    case "limit_min":
    case "limit_max":
    case "limit_daily":
    case "limit_monthly":
      return { reason: code, limit: num(body.limit), used: num(body.used) };
    case "invalid_amount":
      return { reason: "invalid_amount" };
    case "client_ref_conflict":
      return { reason: "client_ref_conflict" };
    case "account_not_verified":
      return { reason: "not_verified" };
    // This Blink server does not open withdrawals to the till (older release).
    case "pos_token_scope":
      return { reason: "unavailable" };
  }
  // A wrong PIN is a 403 WITHOUT a code; any other coded 403 is a refusal of another kind.
  if (status === 403) return code ? { reason: "forbidden" } : { reason: "invalid_pin", attemptsLeft: num(body.attempts_left) };
  if (status === 400 && /pin not set up/i.test(err.message ?? "")) return { reason: "pin_not_set_up" };
  if (status === 502 || status === 503 || status === 504) return { reason: "network", retrySafe: true };
  return { reason: "error", retrySafe: status >= 500 };
}

export type EntryCategory = "order" | "flexy" | "topup" | "withdrawal" | "staff" | "other";

/** The family of a ledger line (its icon and the "what happened" text). */
export function entryCategory(kind: string): EntryCategory {
  switch (kind) {
    case "order_earning":
    case "order_payment":
      return "order";
    case "flexy_purchase":
    case "flexy_refund":
      return "flexy";
    case "topup_online":
    case "deposit":
      return "topup";
    case "withdrawal":
      return "withdrawal";
    case "adjustment":
    case "reversal":
      return "staff";
    default:
      return "other";
  }
}

const EXPLAINED = new Set([
  "order_earning",
  "topup_online",
  "flexy_purchase",
  "flexy_refund",
  "withdrawal",
  "deposit",
  "reversal",
  "opening_balance",
  "offer_bonus",
]);

/** `money.wallet_what_*`: one plain sentence saying what a line is. */
export function entryExplanationKey(e: Pick<WalletEntry, "kind" | "amount">): string {
  if (e.kind === "adjustment") return e.amount >= 0 ? "money.wallet_what_staff_credit" : "money.wallet_what_staff_debit";
  return EXPLAINED.has(e.kind) ? `money.wallet_what_${e.kind}` : "money.wallet_what_other";
}

/** The balance before a line was written. */
export const balanceBefore = (e: Pick<WalletEntry, "amount" | "balance_after">): number => Math.round((e.balance_after - e.amount) * 100) / 100;

/** Short reference shown for an order / request ("#A1B2C3D4"). */
export const shortRef = (id: string): string => `#${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
