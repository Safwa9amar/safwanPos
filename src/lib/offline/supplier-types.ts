import type { ApiCredit, ApiDirectPurchase, ApiPayment, ApiPurchaseOrder, ApiSupplier } from "@/lib/blink/types/suppliers";

/*
 * Stage 3B local row types, in their own module so the shared `types.ts` is not touched yet. When the stage
 * is wired in, `types.ts` re-exports these (plan Task B5). The local rows ARE the wire rows the server pulls
 * (`/pos/suppliers/*`), so the existing `to*` mappers of `lib/blink/types/suppliers.ts` read them as they are.
 */
export type LocalSupplier = ApiSupplier;
export type LocalSupplierPayment = ApiPayment & { updated_at?: string };
export type LocalSupplierCredit = ApiCredit & { updated_at?: string };
export type LocalPurchaseOrder = ApiPurchaseOrder & { updated_at?: string };
export type LocalDirectPurchase = ApiDirectPurchase & { updated_at?: string };

/** What the supplier form edits (camelCase, as the screen holds it). Suppliers are open to every role. */
export interface SupplierForm {
  name: string;
  phone: string;
  contactName?: string;
  email?: string;
  address?: string;
  taxId?: string;
  category?: string;
  paymentTerms?: string;
  deliverySchedule?: string;
  communicationChannel?: string;
  status: "ACTIVE" | "INACTIVE";
  logoUrl?: string;
  contractStartDate?: string | null;
  contractEndDate?: string | null;
  monthlySupplyQuota?: number;
  qualityRating?: number;
  notes?: string;
}

/** The editable supplier columns a till may send in `base` / `changes` (never the balance). Mirrors the server's `SUPPLIER_FIELDS`. */
export const SUPPLIER_FIELDS = [
  "name", "contact_name", "email", "phone", "address", "tax_id", "category", "payment_terms", "delivery_schedule", "communication_channel",
  "status", "logo_url", "contract_start_date", "contract_end_date", "monthly_supply_quota", "quality_rating", "notes",
] as const;
export type SupplierField = (typeof SUPPLIER_FIELDS)[number];
export type SupplierFieldValues = Partial<Record<SupplierField, unknown>>;

export type PaymentChoice = { mode: "full" | "partial" | "credit"; amount?: number };

export interface PurchaseOrderInput {
  supplierId: string;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
  receiveNow: boolean;
  payment?: PaymentChoice;
  items: { productId: string; quantity: number; costPrice: number }[];
}
export interface DirectPurchaseInput {
  storeName?: string;
  notes?: string;
  items: { productId: string; quantity: number; costPrice: number; newPosPrice?: number; expiryDate?: string }[];
}
export interface ReceiveLineInput {
  /** The order line (as the receive dialog lists them). */
  itemId: string;
  receivedNow: number;
  expiryDate?: string;
}

/** Why a supplier / purchase write was refused on this PC (the same codes the server's SQL raises). */
export type SupplierFailureCode =
  | "supplier_in_use" | "supplier_not_found" | "payment_not_found" | "invalid_amount" | "empty_order" | "po_not_found" | "over_receive"
  | "po_has_received" | "po_not_pending" | "purchase_not_found" | "stock_too_low" | "nothing_to_receive" | "item_not_found" | "invalid_item" | "product_not_found" | "po_cancelled";
export interface SupplierFailure {
  success: false;
  code: SupplierFailureCode;
  /** A product name, for `over_receive` / `stock_too_low`. */
  detail?: string;
}
