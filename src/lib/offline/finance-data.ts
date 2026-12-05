import type { Expense, ExpenseCategory, ExpenseWithCategory, IncomeEntryWithCategory } from "@/lib/blink/types/finance";
import type { LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/money-types";
import { mergePersonTotals, type PersonTotals } from "@/lib/people";

const byDateDesc = (a: Date, b: Date) => b.getTime() - a.getTime();

/** Category list for the managers and pickers: by name. */
export function toCategories(rows: LocalFinanceCategory[]): ExpenseCategory[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name }));
}

/** Expenses with their category, newest first. A category deleted since shows an empty name. */
export function toExpenses(rows: LocalExpense[], categories: LocalFinanceCategory[]): ExpenseWithCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows
    .map((r): ExpenseWithCategory => {
      const category = byId.get(r.category_id);
      const expense: Expense = { id: r.id, categoryId: r.category_id, description: r.description, amount: r.amount, expenseDate: new Date(r.expense_date), personName: r.person_name };
      return { ...expense, category: { id: r.category_id, name: category?.name ?? "" } };
    })
    .sort((a, b) => byDateDesc(a.expenseDate, b.expenseDate));
}

export function toIncomeEntries(rows: LocalIncome[], categories: LocalFinanceCategory[]): IncomeEntryWithCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows
    .map((r): IncomeEntryWithCategory => {
      const category = byId.get(r.category_id);
      return {
        id: r.id,
        categoryId: r.category_id,
        details: r.details,
        amount: r.amount,
        entryDate: new Date(r.entry_date),
        personName: r.person_name,
        category: category ? { id: category.id, name: category.name } : null,
      };
    })
    .sort((a, b) => byDateDesc(a.entryDate, b.entryDate));
}

/** Who put money in and who took it out, from the local rows (what `GET /pos/finance/people` computes). */
export function peopleOf(income: LocalIncome[], expenses: LocalExpense[]): PersonTotals[] {
  return mergePersonTotals(
    income.map((r) => ({ personName: r.person_name, amount: r.amount })),
    expenses.map((r) => ({ personName: r.person_name, amount: r.amount }))
  );
}
