import { describe, expect, it } from "vitest";

import ar from "@/locales/ar/suppliers.json";
import en from "@/locales/en/suppliers.json";
import fr from "@/locales/fr/suppliers.json";

const CODES = [
  "supplier_in_use", "supplier_not_found", "payment_not_found", "invalid_amount", "empty_order", "po_not_found", "over_receive", "po_has_received",
  "po_not_pending", "purchase_not_found", "stock_too_low", "nothing_to_receive", "item_not_found", "invalid_item", "product_not_found", "po_cancelled", "not_ready",
];

describe("every refusal of a supplier or purchase write has text in all three languages", () => {
  it("has suppliers.local.err.<code> in en, fr and ar", () => {
    for (const code of CODES) for (const l of [en, fr, ar]) expect((l as Record<string, string>)[`suppliers.local.err.${code}`], code).toBeTruthy();
  });
});
