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
  invoiceTitle: string | null;
  invoiceFooter: string | null;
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
    address: string;
    email: string;
    website: string;
  }>;
}

export type StaffRole = "manager" | "cashier" | "repair";

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  createdAt: Date;
}

export interface ApiStaff {
  id: string;
  name: string;
  role: StaffRole;
  is_active: boolean;
  created_at: string;
}
