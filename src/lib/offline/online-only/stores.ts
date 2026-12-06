import type { OnlineOnlyControl } from "@/lib/offline/online-only-controls";

/**
 * Controls of the `stores` pages that need internet. These pages open and read offline (saved copy); every action is customer-facing,
 * reviewed by Blink, third-party or session-changing, so none is queued. Each is disabled with a plain note while offline
 * (`useCanActOnline` + `OfflineNote`, or `NeedsInternet`). Owned by the stores area agent.
 */
export const storesControls: readonly OnlineOnlyControl[] = [
  { id: "stores_switch", label: "Switch the till to another store", component: "src/components/stores/stores-page-client.tsx", calls: "switchStore", reason: "account", part: "stores" },
  { id: "stores_switch_detail", label: "Switch / manage from a store's page", component: "src/components/stores/store-detail-client.tsx", calls: "switchStore", reason: "account", part: "stores" },
  { id: "stores_create", label: "Create a store (photos, documents and review by Blink)", component: "src/components/stores/create-store-page.tsx", calls: "uploadMerchantFile, createStore", reason: "account", part: "stores" },
  { id: "stores_dashboard", label: "All-stores dashboard", component: "src/components/stores/stores-page-client.tsx", calls: "getGlobalDashboard", reason: "server_service", part: "stores" },
  { id: "store_edit", label: "Edit store info, hours, open now, resubmit for review", component: "src/components/store/store-page-client.tsx", calls: "updateStore, resubmitStore", reason: "server_service", part: "stores" },
  { id: "store_documents", label: "Upload and save store documents", component: "src/components/store/store-page-client.tsx", calls: "uploadStoreDocument, saveStoreDocuments", reason: "file_or_network", part: "stores" },
  { id: "store_customers_actions", label: "Private store: switch, add, approve, decline, block, remove, invite link", component: "src/components/private-customers/customers-page-client.tsx", calls: "setVisibility, addCustomer, actOnCustomer, removeCustomer, getInviteLink", reason: "server_service", part: "stores" },
  { id: "store_riders_actions", label: "Invite, edit and remove a rider", component: "src/components/riders/riders-page-client.tsx", calls: "inviteRider, updateDriver, removeDriver, lookupRider", reason: "server_service", part: "stores" },
  { id: "orders_actions", label: "Accept, reject, mark ready, assign or withdraw a rider on an online order", component: "src/components/orders/orders-page-client.tsx", calls: "actOnOrder, assignOrderRider, cancelOrderOffer", reason: "server_service", part: "stores" },
  { id: "pricing_suggest", label: "Send a new price (Blink applies or reviews it)", component: "src/components/pricing/product-pricing-detail.tsx", calls: "suggestPrice", reason: "server_service", part: "stores" },
  { id: "library_add", label: "Add products from the Blink Library", component: "src/components/product-discovery/product-discovery-client.tsx", calls: "addLibraryProduct", reason: "server_service", part: "stores" },
  { id: "invoice_scan_save", label: "Save or discard a scanned invoice review", component: "src/components/invoice-scan/invoice-scan-review.tsx", calls: "saveInvoiceScan, discardInvoiceScan", reason: "ai", part: "stores" },
];
