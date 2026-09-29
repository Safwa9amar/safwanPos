
"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { toMoney } from "@/lib/money";
import { canonicalPersonName } from "@/lib/person-names";
import { revalidatePath } from "next/cache";
import { z } from "zod";

// --- Expense Actions ---

/**
 * `userId` is deliberately absent: it is resolved from the session. Accepting
 * it from the form let any caller write into another shop's books.
 */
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
    const expenses = await prisma.expense.findMany({
      where: { userId: session.tenantId },
      orderBy: { expenseDate: "desc" },
      include: { category: true },
    });
    return { expenses };
  } catch (error) {
    console.error("Failed to fetch expenses:", error);
    return { error: "Failed to fetch expenses." };
  }
}

export async function upsertExpense(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  const tenantId = session.tenantId;

  const values = Object.fromEntries(formData.entries());
  const validatedFields = ExpenseSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { id, amount, categoryId, personName, ...rest } = validatedFields.data;

  try {
    if (id) {
        const existingExpense = await prisma.expense.findFirst({
          where: { id, userId: tenantId },
          select: { id: true },
        });
        if (!existingExpense) {
            return { error: "Expense not found or access denied."};
        }
    }

    // The category must be one of this tenant's, or an expense could be filed
    // under a category belonging to another shop.
    const category = await prisma.expenseCategory.findFirst({
      where: { id: categoryId, userId: tenantId },
      select: { id: true },
    });
    if (!category) {
      return { errors: { categoryId: ["Category not found or access denied."] } };
    }

    const data = {
      ...rest,
      categoryId,
      amount: toMoney(amount),
      personName: await canonicalPersonName(tenantId, personName),
    };

    await prisma.expense.upsert({
      where: { id: id || "" },
      update: data,
      create: { ...data, userId: tenantId },
    });
    revalidatePath("/expenses");
    // The per-person totals on the income page include expenses.
    revalidatePath("/income");
    return { success: true };
  } catch (error) {
    console.error("Failed to save expense:", error);
    return { error: "Failed to save expense." };
  }
}

/**
 * Deletes one of the tenant's expenses.
 *
 * The ADMIN check now reads the role off the session. It used to look the role
 * up from the caller-supplied id, so an attacker simply passed an admin's id
 * and the check passed for anybody.
 */
export async function deleteExpense(expenseId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    if (session.role !== 'ADMIN') {
        return { error: "You are not authorized to perform this action." };
    }

    try {
        const existingExpense = await prisma.expense.findFirst({
          where: { id: expenseId, userId: session.tenantId },
          select: { id: true },
        });
        if (!existingExpense) {
            return { error: "Expense not found or access denied."};
        }

        await prisma.expense.delete({ where: { id: existingExpense.id }});
        revalidatePath('/expenses');
        revalidatePath('/income');
        return { success: true };
    } catch (error) {
        console.error("Failed to delete expense:", error);
        return { error: "Failed to delete expense." };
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
        const categories = await prisma.expenseCategory.findMany({
            where: { userId: session.tenantId },
            orderBy: { name: 'asc' },
        });
        return { categories };
    } catch (error) {
        console.error("Failed to fetch expense categories:", error);
        return { error: "Failed to fetch expense categories." };
    }
}

export async function upsertExpenseCategory(formData: FormData) {
    const session = await getSession();
    if (!session) return { message: "You are not signed in." };
    const tenantId = session.tenantId;

    const values = Object.fromEntries(formData.entries());
    const validatedFields = ExpenseCategorySchema.safeParse(values);

    if (!validatedFields.success) {
        return { errors: validatedFields.error.flatten().fieldErrors };
    }

    const { id, name } = validatedFields.data;

    try {
        const existingCategory = await prisma.expenseCategory.findFirst({
            where: {
                name,
                userId: tenantId,
                NOT: { id: id || undefined }
            },
            select: { id: true },
        });

        if (existingCategory) {
            return { errors: { name: ["A category with this name already exists."] }};
        }

        if (id) {
            const categoryToUpdate = await prisma.expenseCategory.findFirst({
              where: { id, userId: tenantId },
              select: { id: true },
            });
            if (!categoryToUpdate) return { message: "Category not found or access denied." };
        }

        await prisma.expenseCategory.upsert({
            where: { id: id || '' },
            create: { name, userId: tenantId },
            update: { name }
        });
        revalidatePath('/expenses');
        return { success: true };
    } catch (error) {
        console.error(error);
        return { message: "Failed to save category." };
    }
}

export async function deleteExpenseCategory(categoryId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const categoryToDelete = await prisma.expenseCategory.findFirst({
          where: { id: categoryId, userId: session.tenantId },
          select: { id: true },
        });
        if (!categoryToDelete) return { error: "Category not found or access denied." };

        await prisma.expenseCategory.delete({
            where: { id: categoryToDelete.id }
        });
        revalidatePath('/expenses');
        return { success: true };
    } catch (error: unknown) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code?: string }).code === 'P2003'
        ) {
             return { error: 'Cannot delete category with existing expenses.' };
        }
        console.error(error);
        return { error: 'Failed to delete category.' };
    }
}
