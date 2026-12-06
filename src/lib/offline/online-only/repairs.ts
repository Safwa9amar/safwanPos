import type { OnlineOnlyControl } from "@/lib/offline/online-only-controls";

/** Controls of the `repairs` pages that need internet (each wrapped in `<OnlineOnly>`). Owned by the repairs area agent. */
export const repairsControls: readonly OnlineOnlyControl[] = [
  {
    id: "repairs_notify_whatsapp",
    label: "Send the customer a WhatsApp message (wa.me link)",
    component: "src/components/repairs/repair-detail-client.tsx",
    calls: "window.open(wa.me) then markRepairNotified",
    reason: "file_or_network",
    part: "repairs",
  },
  {
    id: "repairs_notify_sms",
    label: "Send the customer an SMS (sms: link)",
    component: "src/components/repairs/repair-detail-client.tsx",
    calls: "window.open(sms:) then markRepairNotified",
    reason: "file_or_network",
    part: "repairs",
  },
  {
    id: "repairs_receipt_scan",
    label: "Receipt photo and AI scan of a spare-part purchase",
    component: "src/components/repairs/purchases/purchase-sheet.tsx",
    calls: "scanPartReceipt (POST /pos/repairs/purchases/scan)",
    reason: "ai",
    part: "repairs",
  },
  {
    id: "repairs_receipt_scan_button",
    label: "Scan receipt button on the purchases page (opens the camera and the AI read)",
    component: "src/components/repairs/purchases/purchases-page-client.tsx",
    calls: "scanPartReceipt (POST /pos/repairs/purchases/scan)",
    reason: "ai",
    part: "repairs",
  },
  {
    id: "repairs_receipt_photo_view",
    label: "View the photo saved with a purchase",
    component: "src/components/repairs/purchases/purchases-page-client.tsx",
    calls: "getReceiptImage (GET /pos/repairs/purchases/:id/receipt-image)",
    reason: "file_or_network",
    part: "repairs",
  },
];
