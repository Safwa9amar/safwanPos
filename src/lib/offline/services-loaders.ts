import { getDues } from "@/app/blink-cash/actions";
import { getCashWallet } from "@/app/blink-cash/wallet-actions";
import { getEarnings, getScopeStores, type ScopeStore } from "@/app/earnings/actions";
import { getFlexyOverview } from "@/app/flexy/actions";
import { getWalletOverview } from "@/app/flexy/wallet/actions";
import type { EarningsQuery } from "@/lib/blink/types/money";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";

/**
 * The fetchers of the services pages (Blink Cash, Earnings, Flexy), shared by the page (`useSnapshot`) and the background warm-up
 * (`warm/services.ts`), so both store EXACTLY the same shape under the same key. Each throws on failure.
 */

export const loadDues = async () => ensureOk(await getDues()).data;
export const loadEarnings = async (query: EarningsQuery) => ensureOk(await getEarnings(query)).data;

/** The owner's stores, for the scope picker. An empty answer (also what a failure gives) is not stored over a good list. */
export async function loadScopeStores(): Promise<ScopeStore[]> {
  const stores = await getScopeStores();
  if (stores.length === 0) throw new SnapshotFetchError("no stores");
  return stores;
}

export const loadFlexyOverview = async () => ensureOk(await getFlexyOverview()).data;
export const loadWalletOverview = async () => ensureOk(await getWalletOverview()).data;
export const loadCashWallet = async () => ensureOk(await getCashWallet()).data;
