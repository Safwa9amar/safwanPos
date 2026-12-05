/** Wire shapes of blink-server `/pos/zakat*` (snake_case, as returned). */

export type ZakatCalendar = "hijri" | "gregorian";
export type ZakatValuation = "cost" | "retail";
export type ZakatChannel = "zakat_fund" | "mosque" | "direct" | "charity" | "other";

export const ZAKAT_CHANNELS: ZakatChannel[] = ["zakat_fund", "mosque", "direct", "charity", "other"];

export interface ZakatSettings {
  hawl_date: string | null;
  calendar: ZakatCalendar;
  valuation: ZakatValuation;
  gold_price: number | null;
  include_receivables: boolean;
  deduct_supplier_debts: boolean;
}

export interface ZakatDefaults {
  gold_price: number;
  gold_price_source: string;
  nisab_grams: number;
  rates: { hijri: number; gregorian: number };
}

export interface ZakatFigures {
  inventory_cost: number;
  inventory_retail: number;
  products_in_stock: number;
  products_missing_cost: number;
  receivables: number;
  customers_owing: number;
  supplier_debts: number;
  suppliers_owed: number;
  wallet: number;
}

export interface ZakatAssessment {
  id: string;
  hawl_date: string;
  calendar: ZakatCalendar;
  valuation: ZakatValuation;
  inventory_value: number;
  cash: number;
  wallet: number;
  receivables: number;
  other_assets: number;
  debts: number;
  gold_price: number;
  nisab: number;
  zakatable_assets: number;
  net_wealth: number;
  rate: number;
  zakat_due: number;
  paid: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ZakatPayment {
  id: string;
  assessment_id: string | null;
  amount: number;
  paid_at: string;
  channel: ZakatChannel;
  recipient: string | null;
  note: string | null;
  created_at: string;
}

export interface ZakatOverview {
  today: string;
  settings: ZakatSettings;
  defaults: ZakatDefaults;
  figures: ZakatFigures;
  days_left: number | null;
  assessments: ZakatAssessment[];
  payments: ZakatPayment[];
}

export interface AssessmentInput {
  hawl_date: string;
  calendar: ZakatCalendar;
  valuation: ZakatValuation;
  inventory_value: number;
  cash: number;
  wallet: number;
  receivables: number;
  other_assets: number;
  debts: number;
  gold_price: number;
  note?: string;
}

export interface PaymentInput {
  amount: number;
  paid_at: string;
  channel: ZakatChannel;
  recipient?: string;
  note?: string;
  assessment_id?: string;
}
