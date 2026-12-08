import {
  loadDefaultLibrary,
  loadLibraryCategories,
  loadOrders,
  loadPricingReview,
  loadStoreCustomers,
  loadStoreRiders,
  loadStoreSettings,
  loadStoresList,
  prefetchStoreItems,
} from "@/lib/offline/stores-loaders";
import { LIBRARY_CATEGORIES_KEY, PRICING_REVIEW_KEY, STORES_LIST_KEY, STORE_CUSTOMERS_KEY, STORE_RIDERS_KEY, STORE_SETTINGS_KEY, DEFAULT_LIBRARY_KEY, DEFAULT_ORDERS_SCOPE, ordersKey } from "@/lib/offline/stores-snapshots";
import type { WarmerList } from "@/lib/offline/warm/types";

/**
 * Stores area (`/stores`, `/store`, `/store/customers`, `/store/riders`, `/orders`, `/pricing`, `/product-discovery`): the default
 * view of each page. Each fetcher is the page's own (`stores-loaders.ts`, the same function the page's `useSnapshot` calls) and each key
 * comes from the same builder / constant the page uses; `warm-keys.test.ts` checks both. Read-only here.
 * Not warmed: `stores.item.<id>` (stored from the list rows), a library search or category (never kept), `stores.pricing.history.<id>`, `stores.scan.<id>`.
 */
export const storesWarmers: WarmerList = () => [
  // components/stores/stores-page.tsx
  { key: STORES_LIST_KEY, minRole: "owner", fetch: loadStoresList, prefetch: (d) => prefetchStoreItems(d as Awaited<ReturnType<typeof loadStoresList>>) },
  // components/store/store-settings-page.tsx
  { key: STORE_SETTINGS_KEY, minRole: "perm:online_manage", fetch: loadStoreSettings },
  // components/private-customers/customers-page.tsx
  { key: STORE_CUSTOMERS_KEY, minRole: "perm:online_manage", fetch: loadStoreCustomers },
  // components/riders/riders-page.tsx
  { key: STORE_RIDERS_KEY, minRole: "perm:online_manage", fetch: loadStoreRiders },
  // components/orders/orders-page-client.tsx (default scope "active")
  { key: ordersKey(DEFAULT_ORDERS_SCOPE), minRole: "perm:online_orders", fetch: () => loadOrders(DEFAULT_ORDERS_SCOPE) },
  // hooks/use-pricing-products.ts
  { key: PRICING_REVIEW_KEY, minRole: "perm:online_manage", fetch: loadPricingReview },
  // components/product-discovery/product-discovery-page.tsx
  { key: LIBRARY_CATEGORIES_KEY, minRole: "perm:products_view", fetch: loadLibraryCategories },
  // hooks/use-library-list.ts: the default list (no search text, no category), the only library answer this PC keeps
  { key: DEFAULT_LIBRARY_KEY, minRole: "perm:products_view", fetch: loadDefaultLibrary },
];
