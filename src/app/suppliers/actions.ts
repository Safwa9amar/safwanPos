"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { getSession } from "@/lib/blink/session";
import { actionError, nullable } from "@/lib/blink/suppliers-api";
import {
  toCredit,
  toPayment,
  toProductOption,
  toPurchaseOrder,
  toSupplier,
  type ApiCredit,
  type ApiPayment,
  type ApiProductOption,
  type ApiPurchaseOrder,
  type ApiSupplier,
} from "@/lib/blink/types/suppliers";
import { roundMoney } from "@/lib/money";

/**
 * Suppliers, payments, credits and purchase orders — all through blink-server
 * `/pos/suppliers/*`. The store is the one in the POS token; nothing here takes
 * a tenant id. Balance and stock changes happen server-side in SQL functions
 * (row locks), never as read-modify-write from this file.
 */

export async function getSuppliers() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { suppliers } = await blinkFetch<{ suppliers: ApiSupplier[] }>("/pos/suppliers");
    return { suppliers: suppliers.map(toSupplier) };
  } catch (error) {
    return { error: actionError(error, "Failed to fetch suppliers") };
  }
}

/**
 * Products of the Blink store for the purchase-order / direct-purchase pickers
 * (shared with the merchant app — receiving here shows up there). `query`
 * searches name + barcode server-side.
 */
export async function getProductOptions(query?: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { products } = await blinkFetch<{ products: ApiProductOption[] }>("/pos/suppliers/product-options", {
      query: { q: query?.trim() || undefined, limit: 200 },
    });
    return { products: products.map(toProductOption) };
  } catch (error) {
    return { error: actionError(error, "Failed to fetch products") };
  }
}

const SupplierCreditSchema = z.object({
  id: z.string().optional(),
  supplierId: z.string().min(1),
  amount: z.coerce.number().positive("Amount must be positive"),
  reason: z.string().min(1, "Reason is required"),
});

export async function upsertSupplierCredit(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const validatedFields = SupplierCreditSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, supplierId, reason } = validatedFields.data;
  const amount = roundMoney(validatedFields.data.amount);

  try {
    await blinkFetch(
      id ? `/pos/suppliers/credits/${encodeURIComponent(id)}` : `/pos/suppliers/${encodeURIComponent(supplierId)}/credits`,
      { method: id ? "PATCH" : "POST", body: { amount, reason } }
    );
    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to add credit.") };
  }
}

export async function deleteSupplierCredit(creditId: string, supplierId?: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/suppliers/credits/${encodeURIComponent(creditId)}`, { method: "DELETE" });
    if (supplierId) revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath("/suppliers", "layout");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to delete credit.") };
  }
}
