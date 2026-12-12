"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";

import { getManualMethods, getOnlineMethods, getPayment } from "@/app/blink-cash/actions";
import { getEarnings, type ScopeStore } from "@/app/earnings/actions";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { CashWalletOverview } from "@/lib/blink/types/cash-wallet";
import type { ApiEarnings, ApiPayment, ApiPaymentMethod, DuesOverview, EarningsQuery } from "@/lib/blink/types/money";
import {
  CASH_WALLET_KEY,
  DEFAULT_EARNINGS_QUERY,
  DUES_KEY,
  EARNINGS_STORES_KEY,
  OWNER_ONLY,
  PAY_MANUAL_METHODS_KEY,
  PAY_ONLINE_METHODS_KEY,
  earningsKey,
  earningsQueryFromSearch,
  isDefaultEarnings,
  onlinePaymentIdsToPrefetch,
  paymentKey,
} from "@/lib/offline/services";
import { ensureOk } from "@/lib/offline/snapshots";
import { loadCashWallet, loadDues, loadEarnings, loadScopeStores } from "@/lib/offline/services-loaders";

/** The Blink Cash overview (dues, per-store dues, dues payments). Owner only. Shared by Blink Cash, transactions, dues/[id] and pay. */
export function useDues() {
  return useSnapshot<DuesOverview>(DUES_KEY, loadDues, {
    minRole: OWNER_ONLY,
    // The status page of a recent online payment is saved too (one request each, newest 10).
    prefetch: (d) => onlinePaymentIdsToPrefetch(d.transactions).map((id) => ({ key: paymentKey(id), load: async () => ensureOk(await getPayment(id)).data })),
  });
}

/** The owner's Blink Cash wallet: balance, first ledger page, withdrawals waiting for an agent. Owner only. */
export function useCashWallet() {
  return useSnapshot<CashWalletOverview>(CASH_WALLET_KEY, loadCashWallet, { minRole: OWNER_ONLY });
}

/** One online payment (`/payments/<id>`); `id` null = the id is not read yet. */
export function usePayment(id: string | null) {
  return useSnapshot<ApiPayment>(id ? paymentKey(id) : null, async () => ensureOk(await getPayment(id!)).data, { minRole: OWNER_ONLY });
}

/** Enabled online gateways. A failed call throws (so it is never saved as "none enabled"); an empty list is a real answer. */
export function useOnlineMethods(enabled = true) {
  return useSnapshot<ApiPaymentMethod[]>(PAY_ONLINE_METHODS_KEY, async () => ensureOk(await getOnlineMethods()).data, { minRole: OWNER_ONLY, enabled });
}

/** Manual dues methods; `null` = the server call failed and the page falls back to its defaults. */
export function useManualMethods(enabled = true) {
  return useSnapshot<{ id: string; label: string }[] | { none: true }>(
    PAY_MANUAL_METHODS_KEY,
    async () => (await getManualMethods()) ?? { none: true },
    { minRole: OWNER_ONLY, enabled }
  );
}

/** Earnings of one period / scope. One snapshot per combination; the default view is saved whenever another one is opened. */
export function useEarnings(query: EarningsQuery, enabled = true) {
  return useSnapshot<ApiEarnings>(earningsKey(query), () => loadEarnings(query), {
    minRole: OWNER_ONLY,
    enabled,
    prefetch: () => (isDefaultEarnings(query) ? [] : [{ key: earningsKey(DEFAULT_EARNINGS_QUERY), load: async () => ensureOk(await getEarnings(DEFAULT_EARNINGS_QUERY)).data }]),
  });
}

/** The owner's stores, for the scope picker. An empty answer (also what a failure gives) is not stored over a good list. */
export function useScopeStores() {
  return useSnapshot<ScopeStore[]>(
    EARNINGS_STORES_KEY,
    loadScopeStores,
    { minRole: OWNER_ONLY }
  );
}

/** The earnings filter of the URL (`?period&from&to&scope`), read on the client (the server page never sees it). */
export function useEarningsQuery(): EarningsQuery {
  const sp = useSearchParams();
  const raw = sp?.toString() ?? "";
  return useMemo(() => earningsQueryFromSearch(new URLSearchParams(raw)), [raw]);
}
