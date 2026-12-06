import { getCategories } from "@/app/inventory/actions";
import { getOrders } from "@/app/orders/actions";
import { listPricingProducts } from "@/app/pricing/actions";
import { searchLibrary } from "@/app/product-discovery/actions";
import { getStore } from "@/app/store/actions";
import { getCustomers, getVisibility } from "@/app/store/customers/actions";
import { getDrivers } from "@/app/store/riders/actions";
import { getStoresPageData } from "@/app/stores/actions";
import type { ApiLibraryList } from "@/lib/blink/types/library";
import type { OrdersScope } from "@/lib/blink/types/orders";
import type { ApiStoreCustomerList, StoreVisibility } from "@/lib/blink/types/private-customers";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { reviewRowsOf } from "@/lib/offline/pricing-local";
import { SnapshotFetchError, ensureOk, type PrefetchEntry } from "@/lib/offline/snapshots";
import { storeItemKey } from "@/lib/offline/stores-snapshots";

/**
 * The fetchers of the stores-area pages, shared by the page (`useSnapshot`) and the background warm-up (`warm/stores.ts`), so both store
 * EXACTLY the same shape under the same key. Each throws on failure (`useSnapshot` needs that); the `code` reaches `isNetworkError`.
 */

export const loadStoresList = async (): Promise<{ stores: ApiOwnedStore[] }> => {
  const d = await getStoresPageData();
  if (d.error) throw new SnapshotFetchError(d.error, d.code);
  return { stores: d.stores };
};
/** A list row is the whole store (the detail page shows the same fields): each is stored as `stores.item.<id>` without a request. */
export const prefetchStoreItems = (d: { stores: ApiOwnedStore[] }): PrefetchEntry[] => d.stores.map((s) => ({ key: storeItemKey(s.id), data: s }));

export const loadStoreSettings = async () => ensureOk(await getStore()).store;

export interface CustomersSnapshot {
  name: string;
  visibility: StoreVisibility;
  list: ApiStoreCustomerList | null;
}
export async function loadStoreCustomers(): Promise<CustomersSnapshot> {
  const vis = ensureOk(await getVisibility());
  const list = vis.visibility === "private" ? ensureOk(await getCustomers("", 1)).list : null;
  return { name: vis.name, visibility: vis.visibility, list };
}

export const loadStoreRiders = async () => ensureOk(await getDrivers()).drivers;
export const loadOrders = async (scope: OrdersScope) => ensureOk(await getOrders(scope)).orders;
export const loadPricingReview = async () => reviewRowsOf(ensureOk(await listPricingProducts()).products);
export const loadLibraryCategories = async () => ensureOk(await getCategories()).categories ?? [];
/** The default library list (no search text, no category): the only one this PC keeps. */
export const loadDefaultLibrary = async (): Promise<Partial<ApiLibraryList>> => ensureOk(await searchLibrary("", undefined));
