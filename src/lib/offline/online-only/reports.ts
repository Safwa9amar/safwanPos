import type { OnlineOnlyControl } from "@/lib/offline/online-only-controls";

/** Controls of the `reports` pages that need internet (each wrapped in `<OnlineOnly>`). Owned by the reports area agent. */
export const reportsControls: readonly OnlineOnlyControl[] = [
  { id: "reports_ai_generate", label: "Generate an AI business report", component: "src/components/reports/reports-page-client.tsx", calls: "getBusinessReport (POST /pos/reports/ai + POST /pos/reports/history)", reason: "ai", part: "reports" },
  { id: "strategy_ai_chat", label: "Ask Blink AI (strategy chat)", component: "src/components/strategy/blink-ai-chat.tsx", calls: "sendChatMessage (POST /merchant/strategy/chat)", reason: "ai", part: "reports" },
  { id: "history_cancel_server_sale", label: "Cancel a sale this till did not make (older server sale)", component: "src/components/reports/cancel-sale-dialog.tsx", calls: "cancelSale (POST /pos/sales/:id/cancel)", reason: "server_ids", part: "reports" },
  { id: "history_return_items", label: "Return items of a sale (partial return)", component: "src/components/reports/return-sale-dialog.tsx", calls: "returnSaleItems (POST /pos/sales/:id/returns)", reason: "server_ids", part: "reports" },
];
