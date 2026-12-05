/**
 * The controls of the stock screens that need internet even after Stage 3A, as data. Each is wrapped in
 * `<OnlineOnly>` (plan Task A11), which shows `ONLINE_ONLY_KEY` instead of the control while offline. The
 * list is the single place that says why, so a new offline screen can check it (and a test can assert that
 * every wrapped control is here).
 */
export const ONLINE_ONLY_KEY = "sync.needsInternet";

export type OnlineOnlyReason =
  /** The record it needs exists only on the server (a batch id, the library). */
  | "server_ids"
  /** It moves a file, or reads one from the network. */
  | "file_or_network"
  /** The server computes or hosts the answer (price review, discovery, scan). */
  | "server_service"
  /** Out of the scope of this stage; the same pattern as the offline operations can cover it later. */
  | "out_of_scope";

export interface OnlineOnlyControl {
  id: string;
  /** English name, for logs and review notes (the screen shows ONLINE_ONLY_KEY). */
  label: string;
  /** The component that wraps it in `<OnlineOnly>`. */
  component: string;
  /** The server action or service it calls. */
  calls: string;
  reason: OnlineOnlyReason;
  part: "3A" | "3B";
}

export const ONLINE_ONLY_CONTROLS: readonly OnlineOnlyControl[] = [
  { id: "batch_cost", label: "Set a batch's buy price", component: "src/components/inventory/product-stock-tab.tsx", calls: "setBatchCost", reason: "server_ids", part: "3A" },
  { id: "product_import", label: "Import products (CSV / JSON)", component: "src/components/inventory/inventory-page-client.tsx", calls: "importProducts", reason: "file_or_network", part: "3A" },
  { id: "product_export", label: "Export products (CSV / JSON)", component: "src/components/inventory/inventory-page-client.tsx", calls: "getProductsForExport", reason: "file_or_network", part: "3A" },
  { id: "category_import", label: "Import categories", component: "src/components/inventory/categories-page-client.tsx", calls: "importCategories", reason: "file_or_network", part: "3A" },
  { id: "photo_upload", label: "Upload a product photo", component: "src/components/inventory/product-image-picker.tsx", calls: "uploadProductImage", reason: "file_or_network", part: "3A" },
  { id: "image_url_import", label: "Import a product photo from a web address", component: "src/components/inventory/product-image-picker.tsx", calls: "importProductImageFromUrl", reason: "file_or_network", part: "3A" },
  { id: "price_history", label: "Price history", component: "src/components/inventory/product-pricing-panel.tsx", calls: "getPriceHistory", reason: "server_service", part: "3A" },
  { id: "pricing_review", label: "Pricing review", component: "src/components/pricing/pricing-page-client.tsx", calls: "pricing actions", reason: "server_service", part: "3A" },
  { id: "product_discovery", label: "Product discovery / Blink Library", component: "src/components/product-discovery/product-discovery-client.tsx", calls: "product library", reason: "server_service", part: "3A" },
  { id: "invoice_scan", label: "Scan a supplier invoice", component: "src/components/invoice-scan/scan-invoice-button.tsx", calls: "invoice scan", reason: "server_service", part: "3A" },
  { id: "po_library", label: "Blink Library tab of a purchase order", component: "src/components/purchase-order/po-finder.tsx", calls: "searchPurchaseProducts (library)", reason: "server_service", part: "3B" },
  { id: "supplier_invoice_scan", label: "Scan a supplier invoice from a supplier or the purchases page", component: "src/components/suppliers/supplier-detail-page-client.tsx", calls: "invoice scan", reason: "server_service", part: "3B" },
  { id: "purchases_invoice_scan", label: "Scan an invoice from the purchases page", component: "src/components/purchases/purchases-page-client.tsx", calls: "invoice scan", reason: "server_service", part: "3B" },
  { id: "offline_limits", label: "Choose the offline warning and stop-selling hours", component: "src/components/settings/offline/offline-settings-client.tsx", calls: "saveOfflineSettings", reason: "server_service", part: "3B" },
  { id: "supplier_credit", label: "Supplier credits (debt adjustments)", component: "src/components/suppliers/supplier-credit-sheet.tsx", calls: "upsertSupplierCredit", reason: "out_of_scope", part: "3B" },
];

export const onlineOnlyControl = (id: string): OnlineOnlyControl | undefined => ONLINE_ONLY_CONTROLS.find((c) => c.id === id);
export const onlineOnlyFor = (component: string): OnlineOnlyControl[] => ONLINE_ONLY_CONTROLS.filter((c) => c.component === component);

/** Online-only controls work only once Blink was reached: before the first check ("unknown") they count as offline. */
export const canUseOnlineOnly = (connectivity: "unknown" | "online" | "offline"): boolean => connectivity === "online";
