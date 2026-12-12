"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { codeOf, genericErrorMessage } from "@/lib/blink/error-code";
import { AuthError, requireSession } from "@/lib/blink/session";
import {
  CASH_MAX_FALLBACK,
  CASH_PAGE_SIZE,
  balanceOf,
  classifyWithdrawError,
  type ApiCashTx,
  type CashSettings,
  type CashWalletOverview,
  type EntryDirection,
  type WithdrawFailure,
} from "@/lib/blink/types/cash-wallet";
import type { WalletEntriesPage } from "@/lib/blink/types/flexy";

/**
 * The owner's Blink Cash wallet (wallet role `merchant`): what online orders paid with Blink Cash credited, Flexy purchases,
 * top-ups, staff adjustments and withdrawals. Reads `/pos/flexy/wallet/entries` (the ledger, with the balance) and the app's
 * own cash requests (`/transactions/*`) for a withdrawal at an agent. Owner only, never queued: every call needs Blink.
 */

const FALLBACK = "Something went wrong. Please try again.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireOwner() {
  const session = await requireSession();
  if (session.posRole !== "owner") throw new AuthError("Only the store owner can manage Blink Cash.", 403);
  return session;
}

export type CashResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

function fail(e: unknown): { ok: false; error: string; code?: string } {
  if (isRedirectError(e)) throw e; // 401 / locked till
  if (!(e instanceof BlinkApiError)) console.error(e);
  return { ok: false, error: genericErrorMessage(e, FALLBACK), code: codeOf(e) };
}

/** A refusal of the endpoint itself (an older Blink server, or a role it does not serve): the page hides the feature. */
const notOffered = (e: unknown): boolean => e instanceof BlinkApiError && (e.status === 403 || e.status === 404);

const entriesPath = (page: number, direction: EntryDirection) =>
  `/pos/flexy/wallet/entries?page=${page}&limit=${CASH_PAGE_SIZE}${direction === "all" ? "" : `&direction=${direction}`}`;

function toSettings(raw: Partial<CashSettings> | undefined): CashSettings | null {
  if (!raw || typeof raw.min_amount !== "number" || typeof raw.max_amount !== "number") return null;
  return {
    min_amount: raw.min_amount,
    max_amount: raw.max_amount,
    quick_amounts: Array.isArray(raw.quick_amounts) ? raw.quick_amounts.filter((n) => typeof n === "number" && n > 0) : [],
    withdrawal_fee_rate: typeof raw.withdrawal_fee_rate === "number" ? raw.withdrawal_fee_rate : 0,
    pending_expiry_minutes: typeof raw.pending_expiry_minutes === "number" ? raw.pending_expiry_minutes : 15,
    require_pin_for_withdrawal: raw.require_pin_for_withdrawal !== false,
  };
}

/** Balance, the first page of the ledger, the withdrawals still waiting for an agent, and the limits. */
export async function getCashWallet(): Promise<CashResult<CashWalletOverview>> {
  try {
    await requireOwner();
    const [entries, pending, settings] = await Promise.all([
      blinkFetch<WalletEntriesPage>(entriesPath(1, "all")),
      // Not offered by an older server: the wallet still shows, without the withdraw button.
      blinkFetch<{ transactions: ApiCashTx[] }>("/transactions?type=withdrawal&status=pending&limit=5")
        .then((r) => ({ offered: true, list: Array.isArray(r.transactions) ? r.transactions : [] }))
        .catch((e) => {
          if (notOffered(e)) return { offered: false, list: [] as ApiCashTx[] };
          throw e;
        }),
      blinkFetch<{ settings?: Partial<CashSettings> }>("/blink-cash/settings")
        .then((r) => toSettings(r.settings))
        .catch((e) => {
          if (isRedirectError(e)) throw e;
          return null;
        }),
    ]);
    return {
      ok: true,
      data: { balance: balanceOf(entries), entries, pending: pending.list, settings, canWithdraw: pending.offered },
    };
  } catch (e) {
    return fail(e);
  }
}

export async function getCashEntries(page: number, direction: EntryDirection = "all"): Promise<CashResult<WalletEntriesPage>> {
  if (!Number.isInteger(page) || page < 1 || page > 10_000) return { ok: false, error: FALLBACK };
  if (direction !== "all" && direction !== "in" && direction !== "out") return { ok: false, error: FALLBACK };
  try {
    await requireOwner();
    return { ok: true, data: await blinkFetch<WalletEntriesPage>(entriesPath(page, direction)) };
  } catch (e) {
    return fail(e);
  }
}

const validAmount = (amount: unknown): amount is number =>
  typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount <= CASH_MAX_FALLBACK && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;

export interface WithdrawQuote {
  fees: number;
  /** What the agent hands over: amount - fees. */
  total: number;
  fee_rate: number;
}

/** The fee of a withdrawal, as the server will charge it. */
export async function quoteWithdrawal(amount: number): Promise<CashResult<WithdrawQuote>> {
  if (!validAmount(amount)) return { ok: false, error: FALLBACK, code: "invalid_amount" };
  try {
    await requireOwner();
    return { ok: true, data: await blinkFetch<WithdrawQuote>("/transactions/quote", { method: "POST", body: { type: "withdrawal", amount } }) };
  } catch (e) {
    return fail(e);
  }
}

export interface WithdrawInput {
  amount: number;
  pin: string;
  /** Idempotency key of this attempt: a repeat with the same value returns the first request instead of holding the money twice. */
  clientRef: string;
}

export type WithdrawResult = { ok: true; transaction: ApiCashTx } | ({ ok: false } & WithdrawFailure);

/**
 * Ask to withdraw at an agent. The server checks the owner PIN and the limits, holds the amount and answers the request whose
 * QR any approved Blink Cash agent can scan. Nothing leaves the wallet until an agent confirms; cancel / expiry release the hold.
 */
export async function createWithdrawal(input: WithdrawInput): Promise<WithdrawResult> {
  if (!input || !validAmount(input.amount) || typeof input.pin !== "string" || !/^\d{4}$/.test(input.pin) || typeof input.clientRef !== "string" || !UUID.test(input.clientRef)) {
    return { ok: false, reason: "invalid_input" };
  }
  try {
    await requireOwner();
    const res = await blinkFetch<{ transaction: ApiCashTx }>("/transactions/withdrawal", {
      method: "POST",
      body: { amount: input.amount, method: "agent", pin: input.pin, client_ref: input.clientRef },
    });
    if (!res.transaction?.id) return { ok: false, reason: "error", retrySafe: true };
    return { ok: true, transaction: res.transaction };
  } catch (e) {
    if (isRedirectError(e)) throw e;
    if (!(e instanceof BlinkApiError)) console.error(e);
    return { ok: false, ...classifyWithdrawError(e) };
  }
}

/** One withdrawal request (the server expires a lapsed one before answering). */
export async function getWithdrawal(id: string): Promise<CashResult<ApiCashTx>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: "Not found.", code: "not_found" };
  try {
    await requireOwner();
    const res = await blinkFetch<{ transaction: ApiCashTx }>(`/transactions/${encodeURIComponent(id)}`);
    return { ok: true, data: res.transaction };
  } catch (e) {
    // Not this account's request, or not one at all: the page says "not found" either way.
    if (e instanceof BlinkApiError && (e.status === 404 || e.status === 403)) return { ok: false, error: "Not found.", code: "not_found" };
    return fail(e);
  }
}

export type CancelWithdrawalResult =
  | { ok: true; data: ApiCashTx }
  | { ok: false; error: string; code?: string; /** `agent_processing`: seconds until the owner may cancel. */ retryAfter?: number };

/** Cancel a request still waiting for an agent: the held amount goes back to the balance. */
export async function cancelWithdrawal(id: string): Promise<CancelWithdrawalResult> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: "Not found.", code: "not_found" };
  try {
    await requireOwner();
    const res = await blinkFetch<{ transaction: ApiCashTx }>(`/transactions/${encodeURIComponent(id)}/cancel`, { method: "POST" });
    return { ok: true, data: res.transaction };
  } catch (e) {
    const base = fail(e);
    const retry = e instanceof BlinkApiError ? (e.body as { retry_after?: unknown } | undefined)?.retry_after : undefined;
    return typeof retry === "number" ? { ...base, retryAfter: retry } : base;
  }
}
