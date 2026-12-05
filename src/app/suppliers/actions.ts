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

const SupplierSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  contactName: z.string().optional(),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  phone: z.string().min(1, "Phone number is required"),
  address: z.string().optional(),
  taxId: z.string().optional(),
  category: z.string().optional(),
  paymentTerms: z.string().optional(),
  deliverySchedule: z.string().optional(),
  communicationChannel: z.string().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  logoUrl: z.string().url().optional().or(z.literal("")),
  contractStartDate: z.coerce.date().optional().nullable(),
  contractEndDate: z.coerce.date().optional().nullable(),
  monthlySupplyQuota: z.preprocess(
    (val) => (val === "" || val === null ? undefined : val),
    z.coerce.number().optional()
  ),
  qualityRating: z.preprocess(
    (val) => (val === "" || val === null ? undefined : val),
    z.coerce.number().min(1).max(5).optional()
  ),
  notes: z.string().optional(),
});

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

export async function getSupplierById(id: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const { supplier } = await blinkFetch<{
      supplier: ApiSupplier & {
        purchase_orders: ApiPurchaseOrder[];
        payments: ApiPayment[];
        credits: ApiCredit[];
      };
    }>(`/pos/suppliers/${encodeURIComponent(id)}`);
    return {
      supplier: {
        ...toSupplier(supplier),
        purchaseOrders: supplier.purchase_orders.map(toPurchaseOrder),
        payments: supplier.payments.map(toPayment),
        credits: supplier.credits.map(toCredit),
      },
    };
  } catch (error) {
    return { error: actionError(error, "Failed to fetch supplier details.") };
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

export async function upsertSupplier(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "You are not signed in." };

  // `Object.fromEntries` is typed as `FormDataEntryValue`, which cannot hold the
  // `null` the date cleanup below writes, hence the wider record type.
  const values: Record<string, unknown> = Object.fromEntries(formData.entries());

  // Server-side data cleanup before validation
  if (values.contractStartDate === "null" || values.contractStartDate === "") values.contractStartDate = null;
  if (values.contractEndDate === "null" || values.contractEndDate === "") values.contractEndDate = null;

  const validatedFields = SupplierSchema.safeParse(values);

  if (!validatedFields.success) {
    console.error(validatedFields.error.flatten().fieldErrors);
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, ...data } = validatedFields.data;
  const body = {
    name: data.name.trim(),
    contact_name: nullable(data.contactName),
    email: nullable(data.email),
    phone: data.phone.trim(),
    address: nullable(data.address),
    tax_id: nullable(data.taxId),
    category: nullable(data.category),
    payment_terms: nullable(data.paymentTerms),
    delivery_schedule: nullable(data.deliverySchedule),
    communication_channel: nullable(data.communicationChannel),
    status: data.status === "INACTIVE" ? "inactive" : "active",
    logo_url: nullable(data.logoUrl),
    contract_start_date: data.contractStartDate ? data.contractStartDate.toISOString() : null,
    contract_end_date: data.contractEndDate ? data.contractEndDate.toISOString() : null,
    monthly_supply_quota: data.monthlySupplyQuota ?? null,
    quality_rating: data.qualityRating ?? null,
    notes: nullable(data.notes),
  };

  try {
    const { supplier } = id
      ? await blinkFetch<{ supplier: ApiSupplier }>(`/pos/suppliers/${encodeURIComponent(id)}`, { method: "PATCH", body })
      : await blinkFetch<{ supplier: ApiSupplier }>("/pos/suppliers", { method: "POST", body });
    revalidatePath("/suppliers");
    if (id) revalidatePath(`/suppliers/${id}`);
    return { success: true, supplier: toSupplier(supplier) };
  } catch (error) {
    return { message: actionError(error, "Failed to save supplier.") };
  }
}

export async function deleteSupplier(supplierId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/suppliers/${encodeURIComponent(supplierId)}`, { method: "DELETE" });
    revalidatePath("/suppliers");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to delete supplier.") };
  }
}

const PurchaseOrderSchema = z.object({
  supplierId: z.string().min(1),
  expectedDeliveryDate: z.coerce.date().optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        costPrice: z.coerce.number().min(0),
      })
    )
    .min(1, "Order must have at least one item."),
  notes: z.string().optional(),
});

/**
 * Records a purchase order.
 *
 * The supplier balance is deliberately *not* charged here. What a supplier is
 * owed is what has actually been delivered: charging the full order up front
 * and never adjusting it on receipt (as the previous version did) left a shop
 * permanently owing for the 70 units of a 100-unit order that never arrived.
 * `receivePurchaseOrderItems` charges each delivery as it is received.
 */
export async function createPurchaseOrder(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const rawItems = formData.get("items");
  let parsedItems: unknown;
  try {
    parsedItems = typeof rawItems === "string" ? JSON.parse(rawItems) : null;
  } catch {
    return { error: "Invalid purchase order data." };
  }

  const notes = formData.get("notes");
  const validation = PurchaseOrderSchema.safeParse({
    supplierId: formData.get("supplierId") ?? undefined,
    expectedDeliveryDate: formData.get("expectedDeliveryDate") || null,
    notes: typeof notes === "string" && notes !== "" ? notes : undefined,
    items: parsedItems,
  });

  if (!validation.success) {
    console.error(validation.error.flatten().fieldErrors);
    return { error: "Invalid purchase order data." };
  }

  const { supplierId, items, expectedDeliveryDate } = validation.data;

  try {
    const { purchase_order } = await blinkFetch<{ purchase_order: ApiPurchaseOrder }>("/pos/suppliers/purchase-orders", {
      method: "POST",
      body: {
        supplier_id: supplierId,
        expected_delivery_date: expectedDeliveryDate ? expectedDeliveryDate.toISOString() : null,
        notes: validation.data.notes ?? null,
        items: items.map((i) => ({ product_id: i.productId, quantity: i.quantity, cost_price: roundMoney(i.costPrice) })),
      },
    });

    revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath(`/suppliers/new-purchase-order`);
    return { success: true, purchaseOrder: toPurchaseOrder(purchase_order) };
  } catch (error) {
    return { error: actionError(error, "Failed to create purchase order.") };
  }
}

/**
 * Deletes a PENDING purchase order with nothing received. Nothing was charged
 * to the supplier when it was created, so nothing is reversed.
 */
export async function deletePurchaseOrder(purchaseOrderId: string, supplierId?: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/suppliers/purchase-orders/${encodeURIComponent(purchaseOrderId)}`, { method: "DELETE" });
    if (supplierId) revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath("/suppliers", "layout");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to delete purchase order.") };
  }
}

/**
 * Books a delivery against a purchase order: raises stock, records how much of
 * each line has arrived, and charges the supplier for exactly what arrived.
 */
export async function receivePurchaseOrderItems(
  purchaseOrderId: string,
  receivedItems: { purchaseOrderItemId: string; receivedNow: number; expiryDate?: string }[]
) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  // Entries naming the same line are summed server-side before the over-receipt check.
  const items = (receivedItems ?? [])
    .map((e) => ({
      item_id: e?.purchaseOrderItemId,
      received_now: Number(e?.receivedNow),
      ...(typeof e?.expiryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.expiryDate) ? { expiry_date: e.expiryDate } : {}),
    }))
    .filter((e) => e.item_id && Number.isFinite(e.received_now) && e.received_now > 0);

  if (items.length === 0) {
    return { error: "Enter the quantity received for at least one item." };
  }

  try {
    await blinkFetch(`/pos/suppliers/purchase-orders/${encodeURIComponent(purchaseOrderId)}/receive`, {
      method: "POST",
      body: { items },
    });
    revalidatePath("/suppliers", "layout");
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "An error occurred while receiving stock.") };
  }
}

const SupplierPaymentSchema = z.object({
  id: z.string().optional(),
  supplierId: z.string().min(1),
  amount: z.coerce.number().positive("Amount must be positive"),
  notes: z.string().optional(),
});

export async function upsertSupplierPayment(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  const validatedFields = SupplierPaymentSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, supplierId, notes } = validatedFields.data;
  const amount = roundMoney(validatedFields.data.amount);

  try {
    await blinkFetch(
      id ? `/pos/suppliers/payments/${encodeURIComponent(id)}` : `/pos/suppliers/${encodeURIComponent(supplierId)}/payments`,
      { method: id ? "PATCH" : "POST", body: { amount, notes: nullable(notes) } }
    );
    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to record payment.") };
  }
}

export async function deleteSupplierPayment(paymentId: string, supplierId?: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    await blinkFetch(`/pos/suppliers/payments/${encodeURIComponent(paymentId)}`, { method: "DELETE" });
    if (supplierId) revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath("/suppliers", "layout");
    return { success: true };
  } catch (error) {
    return { error: actionError(error, "Failed to delete payment.") };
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
