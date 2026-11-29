/**
 * Finance view models (camelCase — what the expenses / income components use) and the wire
 * shapes of blink-server `/pos/finance/*` (snake_case). Mappers: `@/lib/blink/finance`.
 */

export interface ExpenseCategory {
  id: string;
  name: string;
}
export type IncomeCategory = ExpenseCategory;

export interface Expense {
  id: string;
  categoryId: string;
  description: string;
  amount: number;
  expenseDate: Date;
  personName: string | null;
}
export type ExpenseWithCategory = Expense & { category: ExpenseCategory };

/** Other income / capital put into the shop (`pos_capital_entries`). */
export interface IncomeEntry {
  id: string;
  categoryId: string;
  details: string;
  amount: number;
  entryDate: Date;
  personName: string | null;
}
export type IncomeEntryWithCategory = IncomeEntry & { category: IncomeCategory | null };

// ─── wire ───────────────────────────────────────────────────────────
export interface ApiCategory {
  id: string;
  name: string;
}
export interface ApiExpense {
  id: string;
  category_id: string;
  category: ApiCategory | null;
  description: string;
  amount: number;
  expense_date: string;
  person_name: string | null;
}
export interface ApiIncomeEntry {
  id: string;
  category_id: string;
  category: ApiCategory | null;
  details: string;
  amount: number;
  entry_date: string;
  person_name: string | null;
}
export interface ApiPerson {
  name: string;
  put_in: number;
  taken_out: number;
}
