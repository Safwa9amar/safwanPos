/** Settings / staff view models and the wire shapes of blink-server `/pos/settings` + `/pos/staff`. */

/** Invoice header printed on receipts: store identity (read-only) + `stores.pos_settings`. */
export interface CompanyProfile {
  /** Store name — edited in the Blink app. */
  name: string | null;
  /** Store logo — edited in the Blink app. */
  logoUrl: string | null;
  /** Store phone — edited in the Blink app. */
  phone: string | null;
  address: string | null;
  email: string | null;
  website: string | null;
  taxId1Label: string | null;
  taxId1Value: string | null;
  taxId2Label: string | null;
  taxId2Value: string | null;
  /** Two more legal ids (NIS, RC, AI…) printed on invoices. */
  taxId3Label?: string | null;
  taxId3Value?: string | null;
  taxId4Label?: string | null;
  taxId4Value?: string | null;
  invoiceTitle: string | null;
  invoiceFooter: string | null;
  /** "included" = shelf prices already contain VAT and documents show the VAT part. */
  vatMode?: "none" | "included";
  vatRate?: number | null;
  /** Invoice number prefix (default FA). */
  invoicePrefix?: string | null;
  /** Stamp duty on cash invoices (see lib/invoice/stamp-duty.ts). */
  stampMode?: "none" | "cash";
  stampRate?: number;
  stampMin?: number;
  stampMax?: number | null;
}

export interface ApiSettings {
  store: { id: string; name: string; logo: string | null; phone: string | null };
  settings: Partial<{
    invoice_title: string;
    invoice_footer: string;
    tax_id1_label: string;
    tax_id1_value: string;
    tax_id2_label: string;
    tax_id2_value: string;
    tax_id3_label: string;
    tax_id3_value: string;
    tax_id4_label: string;
    tax_id4_value: string;
    invoice_prefix: string;
    stamp_mode: "none" | "cash";
    stamp_rate: number;
    stamp_min: number;
    stamp_max: number | null;
    address: string;
    email: string;
    website: string;
    vat_mode: "none" | "included";
    vat_rate: number;
  }>;
}

export type StaffRole = "manager" | "cashier" | "repair";

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  createdAt: Date;
  /** Free label shown instead of the role name (a server without permissions sends none). */
  title: string | null;
  /** The STORED overrides on top of the role's defaults (null = none). */
  permissions: Record<string, boolean> | null;
  /** ISO time of their last unlock, when the server tells. */
  lastUnlockAt: string | null;
}

export interface ApiStaff {
  id: string;
  name: string;
  role: StaffRole;
  is_active: boolean;
  created_at: string;
  title?: string | null;
  permissions?: Record<string, boolean> | null;
  last_unlock_at?: string | null;
}
