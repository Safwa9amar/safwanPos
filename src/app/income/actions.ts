"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage, toIncomeEntry } from "@/lib/blink/finance";
import { getSession } from "@/lib/blink/session";
import type { ApiCategory, ApiIncomeEntry } from "@/lib/blink/types/finance";

// --- Income Entry Actions ---

/** The store comes from the session token, never from the form. */
const IncomeEntrySchema = z.object({
  id: z.string().optional(),
  details: z.string().min(1, "Details are required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  entryDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

/** Lists the store's income entries (`pos_capital_entries`) with their category. */
export async function getIncomeEntries() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { entries } = await blinkFetch<{ entries: ApiIncomeEntry[] }>("/pos/finance/income");
    return { entries: entries.map(toIncomeEntry) };
  } catch (error) {
    return { error: apiMessage(error, "Failed to fetch income entries.") };
  }
}

export async function upsertIncomeEntry(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const validatedFields = IncomeEntrySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }
  const { id, categoryId, amount, personName, details, entryDate } = validatedFields.data;
  const body = {
    details,
    amount,
    entry_date: entryDate.toISOString(),
    category_id: categoryId,
    person_name: personName,
  };

  try {
    await blinkFetch(id ? `/pos/finance/income/${id}` : "/pos/finance/income", {
      method: id ? "PATCH" : "POST",
      body,
    });
    revalidatePath("/income");
    revalidatePath("/expenses");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.code === "category_not_found") {
      return { errors: { categoryId: ["Category not found or access denied."] } };
    }
    if (error instanceof BlinkApiError && error.status === 404) {
      return { error: "Entry not found or access denied." };
    }
    return { error: apiMessage(error, "Failed to save income entry.") };
  }
}

export async function deleteIncomeEntry(id: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/finance/income/${id}`, { method: "DELETE" });
    revalidatePath("/income");
    revalidatePath("/expenses");
    return { success: true };
  } catch (error) {
    return { error: apiMessage(error, "Failed to delete income entry.") };
  }
}

// --- Income Category Actions ---

const IncomeCategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Category name is required"),
});

export async function getIncomeCategories() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { categories } = await blinkFetch<{ categories: ApiCategory[] }>("/pos/finance/income-categories");
    return { categories: categories.map((c) => ({ id: c.id, name: c.name })) };
  } catch (error) {
    return { error: apiMessage(error, "Failed to fetch income categories.") };
  }
}

export async function upsertIncomeCategory(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "You are not signed in." };

  const validatedFields = IncomeCategorySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }
  const { id, name } = validatedFields.data;

  try {
    await blinkFetch(id ? `/pos/finance/income-categories/${id}` : "/pos/finance/income-categories", {
      method: id ? "PATCH" : "POST",
      body: { name },
    });
    revalidatePath("/income");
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

export async function deleteIncomeCategory(categoryId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/finance/income-categories/${categoryId}`, { method: "DELETE" });
    revalidatePath("/income");
    return { success: true };
  } catch (error) {
    if (error instanceof BlinkApiError && error.code === "category_in_use") {
      return { error: "Cannot delete category with existing income entries." };
    }
    return { error: apiMessage(error, "Failed to delete income category.") };
  }
}
