import type { LocalCustomer as BaseLocalCustomer } from "@/lib/offline/types";

/*
 * Local row types for the Stage 2 "daily money" tables. They live in their own module so the offline
 * `types.ts` is not touched until the integration step moves them there (plan Task 6, step 3).
 */

/**
 * The customer row after Stage 2: the till copy is wider. The new fields are optional so rows pulled
 * before the upgrade (and the Stage 1A `LocalCustomer`) are still assignable; mappers use `?? null`.
 */
export interface LocalCustomer extends BaseLocalCustomer {
  email?: string | null;
  address?: string | null;
  last_reminded_at?: string | null;
  blink_user_id?: string | null;
  created_at?: string;
}

/** A debt payment or write-off, with the names already resolved by the server. */
export interface LocalCustomerPayment {
  id: string;
  customer_id: string;
  amount: number;
  payment_date: string;
  notes: string | null;
  kind: "payment" | "write_off";
  voided_at: string | null;
  void_reason: string | null;
  recorded_by: string | null;
  voided_by: string | null;
  updated_at: string;
}
/** A sale of a customer. Credit sales of any age; other sales for 90 days. `items` is empty outside that window. */
export interface LocalCustomerSale {
  id: string;
  customer_id: string;
  receipt_no: string;
  sale_date: string;
  payment_type: "cash" | "card" | "credit";
  total_amount: number;
  discount: number;
  amount_paid: number;
  due_date: string | null;
  cancelled_at: string | null;
  updated_at: string;
  items: { id: string; product_title: string; unit: string; quantity: number; price: number; discount: number }[];
}
export interface LocalCustomerRepair {
  id: string;
  customer_id: string;
  ticket_number: number;
  device_model: string;
  status: string;
  final_cost: number | null;
  credit_amount: number;
  collected_at: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalExpense {
  id: string;
  category_id: string;
  description: string;
  amount: number;
  expense_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalIncome {
  id: string;
  category_id: string;
  details: string;
  amount: number;
  entry_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
/** An expense category or an income category (two tables, one shape). */
export interface LocalFinanceCategory {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}
/** What the shop owes a supplier (only those with a balance). */
export interface LocalDebtSupplier {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  last_payment_date: string | null;
}
