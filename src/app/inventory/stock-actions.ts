"use server";

import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { getSession } from "@/lib/blink/session";
import type { AdjustStockBody, AdjustStockResponse, ProductStock } from "@/lib/blink/types/inventory";

const NOT_SIGNED_IN = "You are not signed in.";
const NOT_ALLOWED = "You are not authorized to perform this action.";

async function guard(): Promise<string | null> {
  const session = await getSession();
  if (!session) return NOT_SIGNED_IN;
  if (session.role !== "ADMIN") return NOT_ALLOWED;
  return null;
}

export async function getProductStock(
  id: string,
  reason?: string,
): Promise<{ data?: ProductStock; error?: string }> {
  const denied = await guard();
  if (denied) return { error: denied };
  try {
    const data = await blinkFetch<ProductStock>(`/pos/catalog/products/${encodeURIComponent(id)}/stock`, {
      query: reason ? { reason } : undefined,
    });
    return { data };
  } catch (error) {
    return { error: apiMessage(error, "Failed to load the stock history.") };
  }
}

export async function adjustStock(
  id: string,
  body: AdjustStockBody,
): Promise<{ data?: AdjustStockResponse; error?: string }> {
  const denied = await guard();
  if (denied) return { error: denied };
  try {
    const data = await blinkFetch<AdjustStockResponse>(`/pos/catalog/products/${encodeURIComponent(id)}/stock/adjust`, {
      method: "POST",
      body,
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    return { data };
  } catch (error) {
    return { error: apiMessage(error, "Failed to adjust the stock.") };
  }
}

export async function setBatchCost(batchId: string, unitCost: number): Promise<{ success?: true; error?: string }> {
  const denied = await guard();
  if (denied) return { error: denied };
  try {
    await blinkFetch(`/pos/catalog/stock/batches/${encodeURIComponent(batchId)}`, {
      method: "PATCH",
      body: { unit_cost: unitCost },
    });
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return { error: apiMessage(error, "Failed to set the buy price.") };
  }
}
