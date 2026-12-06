import { snapKey } from "@/lib/offline/snapshots";

/**
 * Snapshot keys and pure helpers of the `stores` area (stores, store settings, orders, pricing, product discovery, invoice scan review).
 * These pages are "open and read offline, act online": every action is customer-facing, reviewed by Blink, third-party or session-changing,
 * so nothing here is queued; only the last answer of each read is kept (`useSnapshot`).
 *
 * Shapes: `stores.list` = `{ stores: ApiOwnedStore[] }`, `stores.item.<id>` = one `ApiOwnedStore`, `stores.store` = `ApiMerchantStore`,
 * `stores.customers` = `{ name, visibility, list }`, `stores.riders` = `ApiStoreDriver[]`, `stores.orders.scope=<scope>` = `OrderView[]`,
 * `stores.pricing.review` = `PricingReviewRow[]`, `stores.pricing.history.<id>` = price changes (dates as ISO strings),
 * `stores.library.…` = the library answer, `stores.library.categories` = the store's categories, `stores.scan.<id>` = `InvoiceScan`.
 */
export const STORES_LIST_KEY = "stores.list";
export const storeItemKey = (id: string) => snapKey("stores.item", id);
export const STORE_SETTINGS_KEY = "stores.store";
export const STORE_CUSTOMERS_KEY = "stores.customers";
export const STORE_RIDERS_KEY = "stores.riders";
export const ordersKey = (scope: "active" | "history") => snapKey("stores.orders", { scope });
/** The scope the orders page opens on (its `useState` initial value, and the one the warm-up saves). */
export const DEFAULT_ORDERS_SCOPE = "active" as const;
export const PRICING_REVIEW_KEY = "stores.pricing.review";
export const priceHistoryKey = (productId: string) => snapKey("stores.pricing.history", productId);
export const LIBRARY_CATEGORIES_KEY = "stores.library.categories";
export const libraryKey = (query: string, category: string) => snapKey("stores.library", { q: query.trim(), category });
/** The default library list (no search text, no category): the key the library browser reads and the warm-up saves. */
export const DEFAULT_LIBRARY_KEY = libraryKey("", "");
/** Only the default library list (no search text, no category) is kept on this PC; everything else is read live. */
export const shouldStoreLibrary = (query: string, category: string): boolean => !query.trim() && !category;
/** Saved library searches from earlier versions (every key under `stores.library.` except the category chips): to delete. */
export const staleLibraryKeys = (keys: readonly string[]): string[] => keys.filter((k) => k.startsWith("stores.library.") && k !== LIBRARY_CATEGORIES_KEY);
export const scanKey = (id: string) => snapKey("stores.scan", id);

/** How often the orders list is refetched: never while offline or with the tab hidden (nothing can arrive; it would only fail). */
export const shouldPollOrders = (o: { online: boolean; hidden: boolean }): boolean => o.online && !o.hidden;
