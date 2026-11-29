"use server";

import { revalidatePath } from "next/cache";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import type { ApiLibraryProduct } from "@/lib/blink/types/catalog";

/**
 * Product discovery over the Blink Library (published catalog items), replacing
 * the old AI + web-scraping search. Blink's own photos, names and barcodes.
 */
export async function searchLibrary(
  query: string,
  category?: string
): Promise<{ products?: ApiLibraryProduct[]; categories?: string[]; error?: string }> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  try {
    const res = await blinkFetch<{ products: ApiLibraryProduct[]; categories: string[] }>("/pos/catalog/library", {
      query: { q: query.trim() || undefined, category: category || undefined },
    });
    return res;
  } catch (error) {
    return { error: catalogError(error, "Failed to search the Blink library.") };
  }
}

export interface AddLibraryInput {
  libraryId: string;
  /** What Blink customers pay (required, > 0): library products go live at once. */
  onlinePrice: number;
  /** Till price; defaults to the online price when omitted. */
  posPrice?: number;
  costPrice?: number;
  stock?: number;
  /** Store category name. */
  category?: string;
}

/** "Add to my store": the library's content, the merchant's prices / stock / category. */
export async function addLibraryProduct(input: AddLibraryInput): Promise<{ success?: boolean; error?: string; code?: string }> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  if (!(input.onlinePrice > 0)) return { error: "Online price must be greater than 0.", code: "price_invalid" };
  try {
    await blinkFetch(`/pos/catalog/library/${encodeURIComponent(input.libraryId)}/add`, {
      method: "POST",
      body: {
        online_price: input.onlinePrice,
        pos_price: input.posPrice,
        cost_price: input.costPrice && input.costPrice > 0 ? input.costPrice : undefined,
        stock: input.stock,
        category: input.category || undefined,
      },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/product-discovery");
    return { success: true };
  } catch (error) {
    const api = asApiError(error);
    if (api) return { error: api.message, code: api.code };
    return { error: catalogError(error, "Could not add the product.") };
  }
}
