"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { actionError, repairSession } from "@/lib/blink/repairs-api";
import { toPurchaseList, type PartPurchaseListData } from "@/lib/blink/types/repairs";
import { parseImageDataUrl } from "@/lib/receipt-image";

/**
 * Parts bought from other stores.
 *
 * The store is a supplier. Whatever is not paid on the day is added to the supplier's balance, so
 * it appears on the debts page and is settled through the supplier's existing payment screen.
 * blink-server does all of it in one transaction (`/pos/repairs/purchases*`).
 */

function revalidateAll(jobIds: (string | null | undefined)[] = []) {
  revalidatePath("/repairs");
  revalidatePath("/repairs/purchases");
  revalidatePath("/debts");
  revalidatePath("/suppliers");
  for (const id of new Set(jobIds)) if (id) revalidatePath(`/repairs/${id}`);
}

export async function getPartPurchases() {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    return toPurchaseList(await blinkFetch("/pos/repairs/purchases"));
  } catch (error) {
    return actionError(error, "Failed to load part purchases.");
  }
}

export type PartPurchaseList = PartPurchaseListData;

const money = z.coerce.number().nonnegative().finite();

const PurchaseSchema = z
  .object({
    supplierId: z.string().optional(),
    newStoreName: z.string().trim().max(190).optional(),
    newStorePhone: z.string().trim().max(190).optional(),
    receiptNumber: z.string().trim().max(190).optional().transform((v) => v || null),
    purchaseDate: z.string().optional(),
    amountPaid: money,
    notes: z.string().trim().max(190).optional().transform((v) => v || null),
    items: z
      .array(
        z.object({
          description: z.string().trim().min(1, "Every item needs a description").max(190),
          quantity: z.coerce.number().positive("Quantity must be positive").finite(),
          unitCost: money,
          /** Fit this item to an open repair job straight away. */
          repairJobId: z.string().optional(),
          /** What to charge the customer for it; defaults to the cost. */
          unitPrice: money.optional(),
        })
      )
      .min(1, "Add at least one item"),
    image: z.string().optional(),
    scanData: z.unknown().optional(),
  })
  .refine((v) => v.supplierId || v.newStoreName, {
    message: "Pick the store or enter its name.",
    path: ["supplierId"],
  });

export type CreatePartPurchaseInput = z.input<typeof PurchaseSchema>;

export async function createPartPurchase(input: CreatePartPurchaseInput) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  const parsed = PurchaseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid purchase." };
  const data = parsed.data;

  // Refused here too so an unusable photo is not uploaded (the server re-checks type and 3 MB).
  if (data.image && !parseImageDataUrl(data.image)) {
    return { error: "The receipt photo is not a supported image, or it is too large." };
  }

  try {
    const out = await blinkFetch<{ purchase_id: string; supplier_id: string }>("/pos/repairs/purchases", {
      method: "POST",
      body: {
        supplier_id: data.supplierId || undefined,
        new_store_name: data.newStoreName || undefined,
        new_store_phone: data.newStorePhone || undefined,
        receipt_number: data.receiptNumber,
        purchase_date: data.purchaseDate || undefined,
        amount_paid: data.amountPaid,
        notes: data.notes,
        scan_data: data.scanData,
        image: data.image || undefined,
        items: data.items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unit_cost: i.unitCost,
          repair_job_id: i.repairJobId || undefined,
          unit_price: i.unitPrice,
        })),
      },
    });
    revalidateAll(data.items.map((i) => i.repairJobId));
    revalidatePath(`/suppliers/${out.supplier_id}`);
    return { success: true as const, purchaseId: out.purchase_id };
  } catch (error) {
    return actionError(error, "Failed to save the purchase.");
  }
}

/** Fits a receipt item that was bought without a job to an open job. */
export async function assignPurchaseItem(itemId: string, jobId: string, unitPrice: number) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  const price = z.number().nonnegative().finite().safeParse(unitPrice);
  if (!price.success) return { error: "Enter the price to charge." };

  try {
    await blinkFetch(`/pos/repairs/purchases/items/${encodeURIComponent(itemId)}/assign`, {
      method: "POST",
      body: { job_id: jobId, unit_price: price.data },
    });
    revalidateAll([jobId]);
    return { success: true as const };
  } catch (error) {
    return actionError(error, "Failed to assign the part.");
  }
}

/**
 * Removes a purchase entered by mistake: its unpaid amount comes off the store's
 * balance and its parts come off open jobs. Refused once a part from it has been
 * charged on a collected job, because that bill is final.
 */
export async function deletePartPurchase(purchaseId: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    await blinkFetch(`/pos/repairs/purchases/${encodeURIComponent(purchaseId)}`, { method: "DELETE" });
    revalidateAll();
    revalidatePath("/repairs/[id]", "page");
    return { success: true as const };
  } catch (error) {
    return actionError(error, "Failed to delete the purchase.");
  }
}

/** The stored receipt photo, as a data URL for display. */
export async function getReceiptImage(purchaseId: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    const { data_url } = await blinkFetch<{ data_url: string }>(`/pos/repairs/purchases/${encodeURIComponent(purchaseId)}/receipt-image`);
    return { dataUrl: data_url };
  } catch (error) {
    return actionError(error, "No photo was saved for this receipt.");
  }
}
