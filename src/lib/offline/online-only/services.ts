import type { OnlineOnlyControl } from "@/lib/offline/online-only-controls";

/**
 * Controls of the `services` pages that need internet (each wrapped in `<OnlineOnly>`, or the page in `<NeedsInternet>`).
 * Every one moves real money, calls a telecom / payment provider or reveals an audited card key: nothing here is ever queued.
 */
export const servicesControls: readonly OnlineOnlyControl[] = [
  { id: "cash_pay_dues_link", label: "Pay dues (button on Blink Cash)", component: "src/components/blink-cash/blink-cash-page-client.tsx", calls: "payDues (via /blink-cash/pay)", reason: "payment", part: "services" },
  { id: "cash_pay_page", label: "Pay dues page (PIN, provider checkout)", component: "src/components/blink-cash/pay-dues-client.tsx", calls: "payDues", reason: "payment", part: "services" },
  { id: "cash_payment_cancel", label: "Cancel an online dues payment", component: "src/components/blink-cash/payment-status-client.tsx", calls: "cancelPayment", reason: "payment", part: "services" },
  { id: "cash_payment_checkout", label: "Open / re-open the provider's checkout page", component: "src/components/blink-cash/payment-status-client.tsx", calls: "checkout_url", reason: "payment", part: "services" },
  { id: "cash_payment_recheck", label: "Check an online payment again", component: "src/components/blink-cash/payment-status-client.tsx", calls: "getPayment", reason: "payment", part: "services" },
  { id: "flexy_send_topup", label: "Send a Flexy top-up", component: "src/components/flexy/topup-panel.tsx", calls: "sendTopup", reason: "payment", part: "services" },
  { id: "flexy_buy_cards", label: "Buy cards", component: "src/components/flexy/cards-panel.tsx", calls: "buyCards", reason: "payment", part: "services" },
  { id: "flexy_refresh_balance", label: "Refresh the Flexy balance", component: "src/components/flexy/flexy-page-client.tsx", calls: "getFlexyBalance", reason: "server_service", part: "services" },
  { id: "flexy_history_refresh_order", label: "Refresh a pending Flexy order", component: "src/components/flexy/flexy-history-client.tsx", calls: "refreshFlexyOrder", reason: "payment", part: "services" },
  { id: "flexy_history_reveal_key", label: "Reveal a card key", component: "src/components/flexy/flexy-history-client.tsx", calls: "revealFlexyKey", reason: "account", part: "services" },
  { id: "flexy_wallet_topup", label: "Add money to the Flexy wallet", component: "src/components/flexy/wallet-client.tsx", calls: "quoteWalletTopup / startWalletTopup", reason: "payment", part: "services" },
  { id: "flexy_wallet_more", label: "More wallet ledger entries", component: "src/components/flexy/wallet-client.tsx", calls: "getWalletEntries", reason: "server_service", part: "services" },
  { id: "earnings_refresh", label: "Refresh earnings", component: "src/components/earnings/earnings-page-client.tsx", calls: "getEarnings", reason: "server_service", part: "services" },
  { id: "support_chat", label: "Support chat (message to Blink support)", component: "src/components/support/support-composer.tsx", calls: "sendSupportMessage", reason: "server_service", part: "services" },
];
