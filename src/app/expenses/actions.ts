"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage, toExpense } from "@/lib/blink/finance";
import { getSession } from "@/lib/blink/session";
import type { ApiCategory, ApiExpense, ApiPerson } from "@/lib/blink/types/finance";
import type { PersonTotals } from "@/lib/people";


// --- Expense Actions ---

/** `userId` is deliberately absent: the store comes from the session token. */
const ExpenseSchema = z.object({
  id: z.string().optional(),
  description: z.string().min(1, "Description is required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  expenseDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

export async function getExpenses() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { expenses } = await blinkFetch<{ expenses: ApiExpense[] }>("/pos/finance/expenses");
    return { expenses: expenses.map(toExpense) };
  } catch (error) {
    return { error: apiMessage(error, "Failed to fetch expenses.") };
  }
}

/** Everyone who has put money in or taken it out, with their totals. */
export async function getPersonTotals(): Promise<PersonTotals[]> {
  try {
    const { people } = await blinkFetch<{ people: ApiPerson[] }>("/pos/finance/people");
    return people.map((p) => ({ name: p.name, putIn: p.put_in, takenOut: p.taken_out }));
  } catch {
    return [];
  }
}

export async function upsertExpense(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const validatedFields = ExpenseSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }
  const { id, amount, categoryId, personName, description, expenseDate } = validatedFields.data;
  const body = {
    description,
    amount,
    expense_date: expenseDate.toISOString(),
    category_id: categoryId,
    person_name: personName,
  };

  try {
    await blinkFetch(id ? `/pos/finance/expenses/${id}` : "/pos/finance/expenses", {
      method: id ? "PATCH" : "POST",
      body,
    });
    revalidatePath("/expenses");
    // The per-person totals on the income page include expenses.
    revalidatePath("/income");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.code === "category_not_found") {
      return { errors: { categoryId: ["Category not found or access denied."] } };
    }
    if (error instanceof BlinkApiError && error.status === 404) {
      return { error: "Expense not found or access denied." };
    }
    return { error: apiMessage(error, "Failed to save expense.") };
  }
}

/** Deleting is owner/manager only; blink-server enforces it. */
export async function deleteExpense(expenseId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (session.role !== "ADMIN") {
    return { error: "You are not authorized to perform this action." };
  }

  try {
    await blinkFetch(`/pos/finance/expenses/${expenseId}`, { method: "DELETE" });
    revalidatePath("/expenses");
    revalidatePath("/income");
    return { success: true };
  } catch (error) {
    return { error: apiMessage(error, "Failed to delete expense.") };
  }
}

// --- Expense Category Actions ---

const ExpenseCategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Category name is required"),
});

export async function getExpenseCategories() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { categories } = await blinkFetch<{ categories: ApiCategory[] }>("/pos/finance/expense-categories");
    return { categories: categories.map((c) => ({ id: c.id, name: c.name })) };
  } catch (error) {
    return { error: apiMessage(error, "Failed to fetch expense categories.") };
  }
}

export async function upsertExpenseCategory(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "You are not signed in." };

  const validatedFields = ExpenseCategorySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }
  const { id, name } = validatedFields.data;

  try {
    await blinkFetch(id ? `/pos/finance/expense-categories/${id}` : "/pos/finance/expense-categories", {
      method: id ? "PATCH" : "POST",
      body: { name },
    });
    revalidatePath("/expenses");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.code === "duplicate") {
      return { errors: { name: ["A category with this name already exists."] } };
    }
    if (error instanceof BlinkApiError && error.status === 404) {
      return { message: "Category not found or access denied." };
    }
    return { message: apiMessage(error, "Failed to save category.") };
  }
}

export async function deleteExpenseCategory(categoryId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/finance/expense-categories/${categoryId}`, { method: "DELETE" });
    revalidatePath("/expenses");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.code === "category_in_use") {
      return { error: "Cannot delete category with existing expenses." };
    }
    return { error: apiMessage(error, "Failed to delete category.") };
  }
}
