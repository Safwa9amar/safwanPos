import { getCategories } from "@/app/inventory/actions";
import { getOrders } from "@/app/orders/actions";
import { listPricingProducts } from "@/app/pricing/actions";
import { getStore } from "@/app/store/actions";
import { getCustomers, getVisibility } from "@/app/store/customers/actions";
import { getDrivers } from "@/app/store/riders/actions";
import { getStoresPageData } from "@/app/stores/actions";
import { reviewRowsOf } from "@/lib/offline/pricing-local";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";
import { LIBRARY_CATEGORIES_KEY, PRICING_REVIEW_KEY, STORES_LIST_KEY, STORE_CUSTOMERS_KEY, STORE_RIDERS_KEY, STORE_SETTINGS_KEY, ordersKey, storeItemKey } from "@/lib/offline/stores-snapshots";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Stores area (`/stores`, `/store`, `/store/customers`, `/store/riders`, `/orders`, `/pricing`, `/product-discovery`): the default
 * view of each page. Each fetcher is the page's own (see the `useSnapshot` call of the page named next to it); read-only here.
 * Not warmed: `stores.item.<id>` (stored from the list rows), `stores.library.<q>` (a search), `stores.pricing.history.<id>`, `stores.scan.<id>`.
 */
export const storesWarmers: WarmerList = () => [
  {
    // components/stores/stores-page.tsx
    key: STORES_LIST_KEY,
    minRole: "owner",
    fetch: async () => {
      const d = await getStoresPageData();
      if (d.error) throw new SnapshotFetchError(d.error, d.code);
      return { stores: d.stores };
    },
    prefetch: (d) => (d as { stores: { id: string }[] }).stores.map((s) => ({ key: storeItemKey(s.id), data: s })),
  },
  // components/store/store-settings-page.tsx
  { key: STORE_SETTINGS_KEY, minRole: "admin", fetch: async () => ensureOk(await getStore()).store },
  {
    // components/private-customers/customers-page.tsx
    key: STORE_CUSTOMERS_KEY,
    minRole: "admin",
    fetch: async () => {
      const vis = ensureOk(await getVisibility());
      const list = vis.visibility === "private" ? ensureOk(await getCustomers("", 1)).list : null;
      return { name: vis.name, visibility: vis.visibility, list };
    },
  },
  // components/riders/riders-page.tsx
  { key: STORE_RIDERS_KEY, minRole: "admin", fetch: async () => ensureOk(await getDrivers()).drivers },
  // components/orders/orders-page-client.tsx (default scope "active")
  { key: ordersKey("active"), minRole: "all", fetch: async () => ensureOk(await getOrders("active")).orders },
  // hooks/use-pricing-products.ts
  { key: PRICING_REVIEW_KEY, minRole: "admin", fetch: async () => reviewRowsOf(ensureOk(await listPricingProducts()).products) },
  // components/product-discovery/product-discovery-page.tsx
  { key: LIBRARY_CATEGORIES_KEY, minRole: "all", fetch: async () => ensureOk(await getCategories()).categories ?? [] },
];
