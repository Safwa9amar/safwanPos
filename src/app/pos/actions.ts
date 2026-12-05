"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import { toSale, toSellablePack, type ApiSale, type ApiSaleStore, type ApiSellablePack, type SellablePack } from "@/lib/blink/types/sales";

/**
 * What the browser is allowed to tell us about a sale.
 *
 * Note what is absent: prices. The client sends product ids and quantities
 * only; blink-server reads every price from the store's catalog inside the
 * sale transaction. (A cart parked overnight in `localStorage` must not
 * complete at yesterday's price, and a tampered request must not set one.)
 */
const CompleteSaleSchema = z.object({
  items: z
    .array(
      z
        .object({
          productId: z.string().min(1).optional(),
          /** A pack line (priced server-side like online orders); sold whole. */
          packId: z.string().min(1).optional(),
          // Fractional quantities are legitimate for goods sold by weight.
          quantity: z.number().positive().finite(),
        })
        .refine((i) => (i.productId === undefined) !== (i.packId === undefined), "Each line needs a product or a pack.")
        .refine((i) => i.packId === undefined || Number.isInteger(i.quantity), "Packs are sold whole.")
    )
    .min(1, "Cart is empty"),
  paymentType: z.enum(["CASH", "CARD", "CREDIT"]),
  customerId: z.string().min(1).optional(),
  /** Credit: the deposit. Cash/card: the cash tendered (for the change). */
  amountPaid: z.number().nonnegative().finite().optional(),
  discount: z.number().nonnegative().finite().optional(),
  /** `YYYY-MM-DD`: when the unpaid part of a credit sale should be settled. */
  dueDate: z.string().optional(),
});

export type CompleteSaleInput = z.infer<typeof CompleteSaleSchema>;

/**
 * Rings up a sale. The atomic work (price lookup, stock decrement with row
 * locks, customer balance + credit limit, receipt number, low-stock alert)
 * happens in blink-server's `pos_complete_sale`; this action only validates
 * the shape and maps the result to the sale view model the receipt uses.
 */
export async function completeSale(input: CompleteSaleInput) {
  const session = await getSession();
  if (!session) {
    return { success: false as const, error: "You are not signed in." };
  }

  const parsed = CompleteSaleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message ?? "Invalid sale." };
  }
  const { items, paymentType, customerId, amountPaid, discount, dueDate } = parsed.data;

  try {
    const res = await blinkFetch<{ sale: ApiSale; store: ApiSaleStore; change: number; warnings?: { product_id: string; title: string; stock_after: number }[] }>("/pos/sales", {
      method: "POST",
      body: {
        items: items.map((i) => (i.packId ? { pack_id: i.packId, quantity: i.quantity } : { product_id: i.productId, quantity: i.quantity })),
        payment_type: paymentType.toLowerCase(),
        customer_id: customerId,
        amount_paid: amountPaid,
        discount,
        due_date: paymentType === "CREDIT" ? dueDate || undefined : undefined,
      },
    });

    revalidatePath("/pos");
    revalidatePath("/reports");
    revalidatePath("/inventory");
    revalidatePath("/stats");
    if (customerId) revalidatePath(`/customers/${customerId}`);

    return { success: true as const, sale: toSale(res.sale, res.store, session.tenantId), change: res.change, warnings: res.warnings ?? [] };
  } catch (error) {
    // Expected failures (not enough stock, credit limit, …) carry a user-facing message.
    const api = asApiError(error);
    if (api && api.status >= 400 && api.status < 500 && api.code !== "sale_failed") {
      return { success: false as const, error: api.message };
    }
    return { success: false as const, error: catalogError(error, "The sale could not be completed. Please try again.") };
  }
}

/** Packs the till can sell (active, priced like online, with stock cover). Empty on failure: the till still works. */
export async function getSellablePacks(): Promise<SellablePack[]> {
  const session = await getSession();
  if (!session) return [];
  try {
    const res = await blinkFetch<{ packs: ApiSellablePack[] }>("/pos/sales/packs");
    return res.packs.map(toSellablePack);
  } catch {
    return [];
  }
}
