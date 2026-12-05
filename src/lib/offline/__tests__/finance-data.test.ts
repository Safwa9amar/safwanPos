import { describe, expect, it } from "vitest";

import { peopleOf, toCategories, toExpenses, toIncomeEntries } from "@/lib/offline/finance-data";
import type { LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/money-types";

const cats: LocalFinanceCategory[] = [{ id: "k2", name: "Rent", created_at: "c", updated_at: "u" }, { id: "k1", name: "Bills", created_at: "c", updated_at: "u" }];
const expense = (over: Partial<LocalExpense> = {}): LocalExpense => ({ id: "e1", category_id: "k1", description: "Power", amount: 40, expense_date: "2026-12-01T00:00:00.000Z", person_name: "Hamza", staff_id: null, created_at: "c", updated_at: "u", ...over });
const income = (over: Partial<LocalIncome> = {}): LocalIncome => ({ id: "i1", category_id: "k2", details: "Top-up", amount: 500, entry_date: "2026-12-02T00:00:00.000Z", person_name: "hamza", staff_id: null, created_at: "c", updated_at: "u", ...over });

describe("finance data", () => {
  it("lists categories by name", () => {
    expect(toCategories(cats).map((c) => c.name)).toEqual(["Bills", "Rent"]);
  });
  it("joins expenses to their category, newest first, with real dates", () => {
    const list = toExpenses([expense(), expense({ id: "e2", expense_date: "2026-12-03T00:00:00.000Z", category_id: "gone" })], cats);
    expect(list.map((e) => e.id)).toEqual(["e2", "e1"]);
    expect(list[1]).toMatchObject({ categoryId: "k1", category: { id: "k1", name: "Bills" }, personName: "Hamza" });
    expect(list[1].expenseDate).toBeInstanceOf(Date);
    expect(list[0].category.name).toBe("");
  });
  it("joins income to its category", () => {
    const list = toIncomeEntries([income()], cats);
    expect(list[0]).toMatchObject({ details: "Top-up", category: { name: "Rent" } });
    expect(list[0].entryDate).toBeInstanceOf(Date);
  });
  it("totals what each person put in and took out, spellings merged", () => {
    expect(peopleOf([income()], [expense()])).toEqual([{ name: "hamza", putIn: 500, takenOut: 40 }]);
  });
});
