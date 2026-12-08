import "server-only";

import { deniedMessage } from "@/lib/permission-errors";

import { BlinkApiError } from "@/lib/blink/client";
import type {
  ApiExpense,
  ApiIncomeEntry,
  ExpenseWithCategory,
  IncomeEntryWithCategory,
} from "@/lib/blink/types/finance";

export function toExpense(r: ApiExpense): ExpenseWithCategory {
  return {
    id: r.id,
    categoryId: r.category_id,
    description: r.description,
    amount: r.amount,
    expenseDate: new Date(r.expense_date),
    personName: r.person_name,
    category: r.category ?? { id: r.category_id, name: "" },
  };
}

export function toIncomeEntry(r: ApiIncomeEntry): IncomeEntryWithCategory {
  return {
    id: r.id,
    categoryId: r.category_id,
    details: r.details,
    amount: r.amount,
    entryDate: new Date(r.entry_date),
    personName: r.person_name,
    category: r.category,
  };
}

/** Message for a failed blink-server call (never throws away a 403). */
export function apiMessage(error: unknown, fallback: string): string {
  if (error instanceof BlinkApiError) {
    if (error.status === 403) return deniedMessage(error.body?.permission);
    return error.message || fallback;
  }
  console.error(fallback, error);
  return fallback;
}
