import type { SnapPatch } from "@/lib/offline/snapshot-types";
import { DEFAULT_VAT_RATE } from "@/lib/vat";

/** Reference conversion `/settings/invoice`: the snapshot key, the call the form makes, and its optimistic patch. See docs/offline-page-recipe.md. */
export const INVOICE_SNAP_KEY = "settings.invoice";

export interface InvoiceFormValues {
  address?: string;
  email?: string;
  website?: string;
  taxId1Label?: string;
  taxId1Value?: string;
  taxId2Label?: string;
  taxId2Value?: string;
  invoiceTitle?: string;
  invoiceFooter?: string;
  /** Prices on the shelf already include VAT. */
  vatIncluded?: boolean;
  /** VAT rate in percent (used only when `vatIncluded`). */
  vatRate?: number;
}

/** The body of `PUT /pos/settings` (same mapping as `upsertCompanyProfile`: an omitted field means "clear it"). */
export const invoiceBody = (v: InvoiceFormValues) => ({
  address: v.address ?? "",
  email: v.email ?? "",
  website: v.website ?? "",
  tax_id1_label: v.taxId1Label ?? "",
  tax_id1_value: v.taxId1Value ?? "",
  tax_id2_label: v.taxId2Label ?? "",
  tax_id2_value: v.taxId2Value ?? "",
  invoice_title: v.invoiceTitle ?? "",
  invoice_footer: v.invoiceFooter ?? "",
  // Left out when the caller does not speak about VAT, so the saved VAT choice is kept.
  ...(v.vatIncluded === undefined
    ? {}
    : v.vatIncluded
      ? { vat_mode: "included" as const, vat_rate: v.vatRate ?? DEFAULT_VAT_RATE }
      : { vat_mode: "none" as const }),
});

const orNull = (s: string | undefined) => (s ? s : null);

/** What the saved profile will look like (CompanyProfile fields), shown at once while the call waits. */
export const invoicePatch = (v: InvoiceFormValues): SnapPatch[] => [
  {
    key: INVOICE_SNAP_KEY,
    op: "merge",
    fields: {
      address: orNull(v.address),
      email: orNull(v.email),
      website: orNull(v.website),
      taxId1Label: orNull(v.taxId1Label),
      taxId1Value: orNull(v.taxId1Value),
      taxId2Label: orNull(v.taxId2Label),
      taxId2Value: orNull(v.taxId2Value),
      invoiceTitle: orNull(v.invoiceTitle),
      invoiceFooter: orNull(v.invoiceFooter),
      ...(v.vatIncluded === undefined ? {} : { vatMode: v.vatIncluded ? "included" : "none" }),
      ...(v.vatIncluded ? { vatRate: v.vatRate ?? DEFAULT_VAT_RATE } : {}),
    },
  },
];
