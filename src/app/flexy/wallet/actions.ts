"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { requirePosRole } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import type {
  FlexyBalance,
  WalletEntriesPage,
  WalletMethodId,
  WalletTopupOptions,
  WalletTopupQuote,
  WalletTopupStart,
  WalletTopupStatus,
} from "@/lib/blink/types/flexy";
import { balanceOf } from "@/lib/blink/types/cash-wallet";
import { WALLET_PAGE_SIZE } from "@/lib/flexy-wallet";

/**
 * Flexy wallet — blink-server `/pos/flexy/wallet/*`. OWNER ONLY: the server answers 403 to a manager / cashier,
 * and the actions assert the role again before calling it.
 */

const FALLBACK = "Something went wrong. Please try again.";

export type WalletResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

function fail(e: unknown): { ok: false; error: string; code?: string } {
  return { ok: false, error: actionError(e, FALLBACK), code: codeOf(e) };
}

async function owner() {
  return requirePosRole("owner");
}

export interface WalletOverview {
  balance: FlexyBalance;
  entries: WalletEntriesPage;
  /** null = online top-up is not available for this account (the page then shows the support note only). */
  options: WalletTopupOptions | null;
}

export async function getWalletOverview(): Promise<WalletResult<WalletOverview>> {
  try {
    await owner();
    const [balance, entries, options] = await Promise.all([
      // The Flexy balance endpoint answers 503 while Flexy itself is switched off; the wallet still exists
      // (online orders credit it), so its figures then come from the ledger answer.
      blinkFetch<FlexyBalance>("/pos/flexy/balance").catch((e) => {
        if (e instanceof BlinkApiError && e.code === "flexy_unavailable") return null;
        throw e;
      }),
      blinkFetch<WalletEntriesPage>(`/pos/flexy/wallet/entries?page=1&limit=${WALLET_PAGE_SIZE}`),
      blinkFetch<WalletTopupOptions>("/pos/flexy/wallet/topup-options").catch((e) => {
        if (e instanceof BlinkApiError && e.code === "topup_unavailable") return null;
        throw e;
      }),
    ]);
    return { ok: true, data: { balance: balance ?? balanceOf(entries), entries, options } };
  } catch (e) {
    return fail(e);
  }
}

export async function getWalletEntries(page: number): Promise<WalletResult<WalletEntriesPage>> {
  try {
    await owner();
    return { ok: true, data: await blinkFetch<WalletEntriesPage>(`/pos/flexy/wallet/entries?page=${page}&limit=${WALLET_PAGE_SIZE}`) };
  } catch (e) {
    return fail(e);
  }
}

export async function quoteWalletTopup(amount: number, method: WalletMethodId): Promise<WalletResult<WalletTopupQuote>> {
  try {
    await owner();
    return { ok: true, data: await blinkFetch<WalletTopupQuote>(`/pos/flexy/wallet/topup-quote?amount=${amount}&method=${method}`) };
  } catch (e) {
    return fail(e);
  }
}

export async function startWalletTopup(amount: number, method: WalletMethodId, locale?: "ar" | "fr" | "en"): Promise<WalletResult<WalletTopupStart>> {
  try {
    await owner();
    return {
      ok: true,
      data: await blinkFetch<WalletTopupStart>("/pos/flexy/wallet/topups", { method: "POST", body: { amount, method, ...(locale ? { locale } : {}) } }),
    };
  } catch (e) {
    return fail(e);
  }
}

export async function getWalletTopupStatus(paymentId: string): Promise<WalletResult<WalletTopupStatus>> {
  try {
    await owner();
    return { ok: true, data: await blinkFetch<WalletTopupStatus>(`/pos/flexy/wallet/topups/${encodeURIComponent(paymentId)}`) };
  } catch (e) {
    return fail(e);
  }
}
