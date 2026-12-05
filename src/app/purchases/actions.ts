"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { getSession } from "@/lib/blink/session";
import { actionError, nullable } from "@/lib/blink/suppliers-api";
import { toDirectPurchase, type ApiDirectPurchase } from "@/lib/blink/types/suppliers";
import { roundMoney } from "@/lib/money";

/**
 * Direct ("cash and carry") purchases through blink-server
 * `/pos/suppliers/direct-purchases`. The store comes from the POS token; the
 * server checks every product belongs to it, so an id can't be pointed at
 * another shop. Stock-in, cost price and (optionally) the till price are written
 * by one SQL function — receiving here shows up in the merchant app.
 */

export async function getDirectPurchases() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { purchases } = await blinkFetch<{ purchases: ApiDirectPurchase[] }>("/pos/suppliers/direct-purchases");
    return { purchases: purchases.map(toDirectPurchase) };
  } catch (error) {
    return { error: actionError(error, "Failed to fetch direct purchases.") };
  }
}

const PurchaseSchema = z.object({
  storeName: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        costPrice: z.coerce.number().min(0),
        newPosPrice: z.coerce.number().positive().optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
    )
    .min(1, "Purchase must have at least one item."),
});

export async function createDirectPurchase(
  items: { productId: string; quantity: number; costPrice: number; newPosPrice?: number; expiryDate?: string }[],
  storeName?: string,
  notes?: string
) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const validation = PurchaseSchema.safeParse({ items, storeName, notes });
  if (!validation.success) {
    console.error(validation.error.flatten().fieldErrors);
    return { error: "Invalid purchase data." };
  }

  try {
    await blinkFetch("/pos/suppliers/direct-purchases", {
      method: "POST",
      body: {
        vendor_name: nullable(validation.data.storeName),
        notes: nullable(validation.data.notes),
        items: validation.data.items.map((i) => ({
          product_id: i.productId,
          quantity: i.quantity,
          cost_price: roundMoney(i.costPrice),
          ...(i.newPosPrice ? { new_pos_price: roundMoney(i.newPosPrice) } : {}),
          ...(i.expiryDate ? { expiry_date: i.expiryDate } : {}),
        })),
      },
    });

    revalidatePath(`/purchases`);
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to create direct purchase.") };
  }
}

/**
 * Deletes a direct purchase and reverses the stock it added.
 *
 * The reversal is refused (server-side) when a line has since been sold down:
 * receiving 10, selling 8 and deleting must not leave the product at -8.
 */
export async function deleteDirectPurchase(purchaseId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/suppliers/direct-purchases/${encodeURIComponent(purchaseId)}`, { method: "DELETE" });
    revalidatePath(`/purchases`);
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to delete purchase.") };
  }
}
