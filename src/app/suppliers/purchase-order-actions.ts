"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { AuthError, requirePosRole } from "@/lib/blink/session";
import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import { actionError } from "@/lib/blink/suppliers-api";
import {
  toLibraryHit,
  toPurchaseLookup,
  toPurchaseProduct,
  toUsualProduct,
  type ApiPurchaseLookup,
  type ApiPurchaseSearch,
  type ApiUsualProduct,
  type LibraryHit,
  type PurchaseLookup,
  type PurchaseProduct,
  type PurchaseSource,
  type UsualProduct,
} from "@/lib/blink/types/purchase-order";
import { toPurchaseOrder, type ApiPurchaseOrder } from "@/lib/blink/types/suppliers";
import type { ApiProduct } from "@/lib/blink/types/catalog";
import { roundMoney } from "@/lib/money";

/**
 * New-purchase-order screen: scan lookup, unified product search, usual
 * products, the order save (optionally received at once + supplier payment),
 * and the two ways to put a new product in the store from this screen.
 */

const NOT_SIGNED_IN = "You are not signed in.";

export async function lookupPurchaseBarcode(code: string, supplierId?: string): Promise<{ lookup?: PurchaseLookup; error?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  try {
    const res = await blinkFetch<ApiPurchaseLookup>(`/pos/suppliers/purchase-lookup/${encodeURIComponent(code)}`, {
      query: { supplier_id: supplierId },
    });
    return { lookup: toPurchaseLookup(res) };
  } catch (error) {
    return { error: actionError(error, "Failed to look up the barcode.") };
  }
}

export async function searchPurchaseProducts(
  q: string,
  supplierId: string | undefined,
  source: PurchaseSource = "all",
  limit = 20
): Promise<{ products?: PurchaseProduct[]; library?: LibraryHit[]; error?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  try {
    const res = await blinkFetch<ApiPurchaseSearch>("/pos/suppliers/purchase-products", {
      query: { q: q.trim() || undefined, supplier_id: supplierId, source, limit },
    });
    return { products: res.products.map(toPurchaseProduct), library: (res.library ?? []).map(toLibraryHit) };
  } catch (error) {
    return { error: actionError(error, "Failed to search products.") };
  }
}

export async function getUsualProducts(supplierId: string, limit = 30): Promise<{ products?: UsualProduct[]; error?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  try {
    const res = await blinkFetch<{ products: ApiUsualProduct[] }>(`/pos/suppliers/${encodeURIComponent(supplierId)}/usual-products`, {
      query: { limit },
    });
    return { products: res.products.map(toUsualProduct) };
  } catch (error) {
    return { error: actionError(error, "Failed to load usual products.") };
  }
}

const SaveSchema = z.object({
  supplierId: z.string().min(1),
  expectedDeliveryDate: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  receiveNow: z.boolean(),
  payment: z.object({ mode: z.enum(["full", "partial", "credit"]), amount: z.number().positive().optional() }).optional(),
  items: z
    .array(z.object({ productId: z.string().min(1), quantity: z.number().positive(), costPrice: z.number().min(0) }))
    .min(1),
});
export type SavePurchaseOrderInput = z.input<typeof SaveSchema>;

/** Creates the purchase order; with `receiveNow` the server also receives every line and records the payment, in one transaction. */
export async function savePurchaseOrder(input: SavePurchaseOrderInput): Promise<{ success?: true; purchaseOrderId?: string; error?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  const parsed = SaveSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid purchase order data." };
  const v = parsed.data;
  if (v.payment && !v.receiveNow) return { error: "Invalid purchase order data." };
  if (v.payment?.mode === "partial" && !v.payment.amount) return { error: "Invalid purchase order data." };

  try {
    const { purchase_order } = await blinkFetch<{ purchase_order: ApiPurchaseOrder }>("/pos/suppliers/purchase-orders", {
      method: "POST",
      body: {
        supplier_id: v.supplierId,
        expected_delivery_date: v.expectedDeliveryDate ? new Date(v.expectedDeliveryDate).toISOString() : null,
        notes: v.notes?.trim() ? v.notes.trim() : null,
        items: v.items.map((i) => ({ product_id: i.productId, quantity: i.quantity, cost_price: roundMoney(i.costPrice) })),
        ...(v.receiveNow && {
          receive_now: true,
          payment: v.payment
            ? { mode: v.payment.mode, ...(v.payment.mode === "partial" && { amount: roundMoney(v.payment.amount ?? 0) }) }
            : { mode: "credit" },
        }),
      },
    });
    revalidatePath(`/suppliers/${v.supplierId}`);
    revalidatePath("/suppliers", "layout");
    if (v.receiveNow) revalidatePath("/inventory");
    return { success: true, purchaseOrderId: toPurchaseOrder(purchase_order).id };
  } catch (error) {
    return { error: actionError(error, "Failed to create purchase order.") };
  }
}

/** Shapes a freshly created store product as a purchase product (nothing bought yet). */
function fromStoreProduct(p: ApiProduct): PurchaseProduct {
  return {
    id: p.id,
    name: p.title,
    image: p.image || null,
    barcode: p.barcodes?.[0] ?? null,
    stock: Number(p.stock ?? 0),
    minStock: p.min_stock == null ? null : Number(p.min_stock),
    unit: p.sale_unit,
    costPrice: p.cost_price,
    posPrice: p.pos_price,
    lastCost: null,
    lastBoughtAt: null,
  };
}

/** "＋ Add to store & order": the library item as a store product (owner/manager). */
export async function addLibraryForOrder(input: {
  libraryId: string;
  onlinePrice: number;
  posPrice?: number;
  costPrice?: number;
}): Promise<{ product?: PurchaseProduct; error?: string; code?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  if (!(input.onlinePrice > 0)) return { error: "Online price must be greater than 0.", code: "price_invalid" };
  try {
    await requirePosRole("owner", "manager");
    const { product } = await blinkFetch<{ product: ApiProduct }>(`/pos/catalog/library/${encodeURIComponent(input.libraryId)}/add`, {
      method: "POST",
      body: {
        online_price: input.onlinePrice,
        pos_price: input.posPrice,
        cost_price: input.costPrice && input.costPrice > 0 ? roundMoney(input.costPrice) : undefined,
        stock: 0,
      },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    revalidatePath("/product-discovery");
    return { product: fromStoreProduct(product) };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    const api = asApiError(error);
    if (api) return { error: api.message, code: api.code };
    return { error: catalogError(error, "Could not add the product.") };
  }
}

const QuickSchema = z.object({
  name: z.string().trim().min(1),
  barcode: z.string().trim().min(1),
  cost: z.number().min(0),
  price: z.number().min(0),
  unit: z.string().min(1).default("each"),
});

/** Quick-create sheet: a minimal store product (stock 0) from a scanned unknown barcode (owner/manager). */
export async function quickCreateForOrder(input: z.input<typeof QuickSchema>): Promise<{ product?: PurchaseProduct; error?: string; code?: string }> {
  const session = await getSession();
  if (!session) return { error: NOT_SIGNED_IN };
  const parsed = QuickSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid product data." };
  const v = parsed.data;
  try {
    await requirePosRole("owner", "manager");
    const { product } = await blinkFetch<{ product: ApiProduct }>("/pos/catalog/products", {
      method: "POST",
      body: {
        title: v.name,
        barcodes: [v.barcode],
        pos_price: roundMoney(v.price),
        cost_price: v.cost > 0 ? roundMoney(v.cost) : null,
        stock: 0,
        min_stock: 0,
        category: "",
        sale_unit: v.unit.toLowerCase(),
        image: "",
      },
    });
    revalidatePath("/inventory");
    revalidatePath("/pos");
    return { product: fromStoreProduct(product) };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    const api = asApiError(error);
    if (api) return { error: api.message, code: api.code };
    return { error: catalogError(error, "Could not create the product.") };
  }
}
