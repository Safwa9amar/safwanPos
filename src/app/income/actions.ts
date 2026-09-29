
"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { toMoney } from "@/lib/money";
import { canonicalPersonName } from "@/lib/person-names";
import { revalidatePath } from "next/cache";
import { z } from "zod";

// --- Income Entry Actions ---

/**
 * `userId` is deliberately absent: it is resolved from the session rather than
 * accepted from the browser.
 */
const IncomeEntrySchema = z.object({
  id: z.string().optional(),
  details: z.string().min(1, "Details are required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  entryDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

/**
 * Lists the tenant's income entries.
 *
 * The Prisma relation is called `IncomeCategory`; the UI expects `category`.
 * The rename happens here so the query and the component type agree.
 */
export async function getIncomeEntries() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const rows = await prisma.capitalEntry.findMany({
      where: { userId: session.tenantId },
      orderBy: { entryDate: "desc" },
      include: { IncomeCategory: true },
    });
    const entries = rows.map(({ IncomeCategory, ...entry }) => ({
      ...entry,
      category: IncomeCategory,
    }));
    return { entries };
  } catch (error) {
    console.error("Failed to fetch income entries:", error);
    return { error: "Failed to fetch income entries." };
  }
}

export async function upsertIncomeEntry(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  // Scope on the tenant, not the individual: a cashier's entries belong to the
  // shop owner's books, and `getUserIdFromRequest` returned the individual id.
  const tenantId = session.tenantId;

  const values = Object.fromEntries(formData.entries());
  const validatedFields = IncomeEntrySchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { id, categoryId, amount, personName, ...data } = validatedFields.data;

  try {
    if (id) {
        const existingEntry = await prisma.capitalEntry.findFirst({
          where: { id, userId: tenantId },
          select: { id: true },
        });
        if (!existingEntry) {
            return { error: "Entry not found or access denied." };
        }
    }

    const category = await prisma.incomeCategory.findFirst({
      where: { id: categoryId, userId: tenantId },
      select: { id: true },
    });
    if (!category) {
      return { errors: { categoryId: ["Category not found or access denied."] } };
    }

    const dataToSave = {
      ...data,
      amount: toMoney(amount),
      personName: await canonicalPersonName(tenantId, personName),
      IncomeCategoryId: categoryId,
      userId: tenantId,
    };

    await prisma.capitalEntry.upsert({
      where: { id: id || "" },
      update: dataToSave,
      create: dataToSave,
    });
    revalidatePath("/income");
    revalidatePath("/expenses");
    return { success: true };
  } catch (error) {
    console.error("Failed to add income entry:", error);
    return { error: "Failed to save income entry." };
  }
}


export async function deleteIncomeEntry(id: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const entry = await prisma.capitalEntry.findFirst({
            where: { id, userId: session.tenantId },
            select: { id: true },
        });

        if (!entry) {
            return { error: "Entry not found or you do not have permission." };
        }

        await prisma.capitalEntry.delete({
            where: { id: entry.id }
        });
        revalidatePath("/income");
        revalidatePath("/expenses");
        return { success: true };
    } catch (error) {
        console.error("Failed to delete income entry:", error);
        return { error: "Failed to delete income entry." };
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
        const categories = await prisma.incomeCategory.findMany({
            where: { userId: session.tenantId },
            orderBy: { name: 'asc' },
        });
        return { categories };
    } catch (error) {
        console.error("Failed to fetch income categories:", error);
        return { error: "Failed to fetch income categories." };
    }
}

export async function upsertIncomeCategory(formData: FormData) {
    const session = await getSession();
    if (!session) return { message: "You are not signed in." };
    const tenantId = session.tenantId;

    const values = Object.fromEntries(formData.entries());
    const validatedFields = IncomeCategorySchema.safeParse(values);

    if (!validatedFields.success) {
        return { errors: validatedFields.error.flatten().fieldErrors };
    }

    const { id, name } = validatedFields.data;

    try {
        const existingCategory = await prisma.incomeCategory.findFirst({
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
            const categoryToUpdate = await prisma.incomeCategory.findFirst({
              where: { id, userId: tenantId },
              select: { id: true },
            });
            if (!categoryToUpdate) return { message: "Category not found or access denied." };
        }

        await prisma.incomeCategory.upsert({
            where: { id: id || '' },
            create: { name, userId: tenantId },
            update: { name }
        });
        revalidatePath('/income');
        return { success: true };
    } catch (error) {
        console.error(error);
        return { message: "Failed to save category." };
    }
}

export async function deleteIncomeCategory(categoryId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const categoryToDelete = await prisma.incomeCategory.findFirst({
          where: { id: categoryId, userId: session.tenantId },
          select: { id: true },
        });
        if (!categoryToDelete) return { error: "Category not found or access denied." };

        await prisma.incomeCategory.delete({
            where: { id: categoryToDelete.id }
        });
        revalidatePath('/income');
        return { success: true };
    } catch (error: unknown) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code?: string }).code === 'P2003'
        ) {
             return { error: 'Cannot delete category with existing income entries.' };
        }
        console.error(error);
        return { error: 'Failed to delete category.' };
    }
}
