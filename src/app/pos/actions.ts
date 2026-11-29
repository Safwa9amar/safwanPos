"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";
import { asApiError, catalogError } from "@/lib/blink/catalog-api";
import { toSale, type ApiSale, type ApiSaleStore } from "@/lib/blink/types/sales";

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
      z.object({
        productId: z.string().min(1),
        // Fractional quantities are legitimate for goods sold by weight.
        quantity: z.number().positive().finite(),
      })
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
    const res = await blinkFetch<{ sale: ApiSale; store: ApiSaleStore; change: number }>("/pos/sales", {
      method: "POST",
      body: {
        items: items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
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

    return { success: true as const, sale: toSale(res.sale, res.store, session.tenantId), change: res.change };
  } catch (error) {
    // Expected failures (not enough stock, credit limit, …) carry a user-facing message.
    const api = asApiError(error);
    if (api && api.status >= 400 && api.status < 500 && api.code !== "sale_failed") {
      return { success: false as const, error: api.message };
    }
    return { success: false as const, error: catalogError(error, "The sale could not be completed. Please try again.") };
  }
}
