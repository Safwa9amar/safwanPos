/** Translate function handed to templates so they stay pure and testable. */
export type TFn = (key: string, options?: Record<string, unknown>) => string;

export interface ShopHeader {
  name: string | null;
  logoUrl: string | null;
  phone?: string | null;
  address?: string | null;
  email?: string | null;
  website?: string | null;
  taxId1Label?: string | null;
  taxId1Value?: string | null;
  taxId2Label?: string | null;
  taxId2Value?: string | null;
  invoiceTitle?: string | null;
  invoiceFooter?: string | null;
  vatMode?: string | null;
  vatRate?: number | null;
}
