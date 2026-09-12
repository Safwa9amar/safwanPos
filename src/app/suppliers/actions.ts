"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SupplierStatus } from "@prisma/client";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";

/**
 * Every action in this file resolves the tenant from the session cookie.
 *
 * Server Actions are public HTTP endpoints: the previous version took the
 * owning `userId` as an argument (or as a `userId` form field), so any signed-in
 * caller could read and mutate another shop's suppliers, purchase orders and
 * balances simply by substituting an id.
 */

const SupplierSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  contactName: z.string().optional(),
  email: z.string().email("Invalid email address").optional().or(z.literal('')),
  phone: z.string().min(1, "Phone number is required"),
  address: z.string().optional(),
  taxId: z.string().optional(),
  category: z.string().optional(),
  paymentTerms: z.string().optional(),
  deliverySchedule: z.string().optional(),
  communicationChannel: z.string().optional(),
  status: z.nativeEnum(SupplierStatus),
  logoUrl: z.string().url().optional().or(z.literal('')),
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

/** Message of a thrown `Error`, or `fallback` for anything else. */
function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** True when the thrown value is the Prisma error with the given code. */
function hasPrismaCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === code
  );
}

/**
 * Asserts every id in `productIds` is a product owned by `tenantId`.
 *
 * Without this a caller could attach another tenant's product to their own
 * purchase order and then inflate that tenant's stock by "receiving" it.
 * Mirrors the check `completeSale` makes in `src/app/pos/actions.ts`.
 */
async function assertProductsBelongToTenant(
  client: Pick<typeof prisma, "product">,
  productIds: string[],
  tenantId: string
): Promise<void> {
  const unique = [...new Set(productIds)];
  if (unique.length === 0) return;

  const owned = await client.product.findMany({
    where: { id: { in: unique }, userId: tenantId },
    select: { id: true },
  });

  if (owned.length !== unique.length) {
    throw new Error("One or more products were not found or do not belong to you.");
  }
}

export async function getSuppliers() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const suppliers = await prisma.supplier.findMany({
      where: { userId: session.tenantId },
      orderBy: { name: "asc" },
    });
    return { suppliers };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch suppliers" };
  }
}

export async function getSupplierById(id: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const supplier = await prisma.supplier.findFirst({
      where: { id, userId: session.tenantId },
      include: {
        purchaseOrders: {
          include: {
            items: {
              include: {
                product: true,
              },
            },
          },
          orderBy: { orderDate: 'desc' },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
        },
        credits: {
          orderBy: { adjustmentDate: 'desc' },
        },
      },
    });
    if (!supplier) return { error: "Supplier not found or access denied." };
    return { supplier };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch supplier details." };
  }
}

export async function upsertSupplier(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "You are not signed in." };
  const tenantId = session.tenantId;

  // `Object.fromEntries` is typed as `FormDataEntryValue`, which cannot hold the
  // `null` the date cleanup below writes, hence the wider record type.
  const values: Record<string, unknown> = Object.fromEntries(formData.entries());

  // Server-side data cleanup before validation
  if (values.contractStartDate === 'null' || values.contractStartDate === '') values.contractStartDate = null;
  if (values.contractEndDate === 'null' || values.contractEndDate === '') values.contractEndDate = null;

  const validatedFields = SupplierSchema.safeParse(values);

  if (!validatedFields.success) {
    console.error(validatedFields.error.flatten().fieldErrors);
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { id, ...data } = validatedFields.data;

  try {
    if (id) {
      const existingSupplier = await prisma.supplier.findFirst({
        where: { id, userId: tenantId },
        select: { id: true },
      });
      if (!existingSupplier) return { message: "Supplier not found or access denied." };
    }
    const supplier = await prisma.supplier.upsert({
      where: { id: id || "" },
      update: data,
      create: { ...data, userId: tenantId },
    });
    revalidatePath("/suppliers");
    if (id) revalidatePath(`/suppliers/${id}`);
    return { success: true, supplier };
  } catch (error) {
    console.error(error);
    return { message: "Failed to save supplier." };
  }
}

export async function deleteSupplier(supplierId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, userId: session.tenantId },
      select: { id: true },
    });
    if (!supplier) return { error: "Supplier not found or access denied." };

    await prisma.supplier.delete({ where: { id: supplier.id } });
    revalidatePath('/suppliers');
    return { success: true };
  } catch (error) {
    if (hasPrismaCode(error, 'P2003')) {
      return { error: "Cannot delete supplier with existing purchase orders." };
    }
    console.error(error);
    return { error: "Failed to delete supplier." };
  }
}

const PurchaseOrderSchema = z.object({
  supplierId: z.string().min(1),
  expectedDeliveryDate: z.coerce.date().optional().nullable(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.coerce.number().int().min(1),
    costPrice: z.coerce.number().min(0),
  })).min(1, "Order must have at least one item."),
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
  const tenantId = session.tenantId;

  const rawItems = formData.get('items');
  let parsedItems: unknown;
  try {
    parsedItems = typeof rawItems === 'string' ? JSON.parse(rawItems) : null;
  } catch {
    return { error: "Invalid purchase order data." };
  }

  const notes = formData.get('notes');
  const validation = PurchaseOrderSchema.safeParse({
    supplierId: formData.get('supplierId') ?? undefined,
    expectedDeliveryDate: formData.get('expectedDeliveryDate') || null,
    notes: typeof notes === 'string' && notes !== '' ? notes : undefined,
    items: parsedItems,
  });

  if (!validation.success) {
    console.error(validation.error.flatten().fieldErrors);
    return { error: "Invalid purchase order data." };
  }

  const { supplierId, items, expectedDeliveryDate } = validation.data;

  try {
    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, userId: tenantId },
      select: { id: true },
    });
    if (!supplier) return { error: "Supplier not found or access denied." };

    await assertProductsBelongToTenant(prisma, items.map(item => item.productId), tenantId);

    const lines = items.map(item => ({
      productId: item.productId,
      quantity: item.quantity,
      costPrice: roundMoney(item.costPrice),
    }));
    const totalCost = sumMoney(lines.map(line => roundMoney(line.costPrice * line.quantity)));

    const purchaseOrder = await prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.create({
        data: {
          userId: tenantId,
          supplierId,
          expectedDeliveryDate,
          notes: validation.data.notes,
          totalCost,
          status: 'PENDING',
          items: {
            create: lines.map(line => ({
              productId: line.productId,
              quantity: line.quantity,
              costPrice: line.costPrice,
              receivedQuantity: 0,
            })),
          },
        },
        include: {
          items: true,
        },
      });

      // Add to price history
      for (const [index, line] of lines.entries()) {
        await tx.purchasePriceHistory.create({
          data: {
            productId: line.productId,
            price: line.costPrice,
            userId: tenantId,
            purchaseOrderItemId: po.items[index].id,
          },
        });
      }

      return po;
    });

    revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath(`/suppliers/new-purchase-order`);
    return { success: true, purchaseOrder };
  } catch (error) {
    console.error(error);
    return { error: errorMessage(error, "Failed to create purchase order.") };
  }
}

/**
 * Deletes a PENDING purchase order.
 *
 * Nothing was charged to the supplier when the order was created, so nothing is
 * reversed here. A PENDING order should have no received lines; if it somehow
 * does, the delete is refused rather than silently stranding stock that has
 * already been added to inventory and money already charged.
 */
export async function deletePurchaseOrder(purchaseOrderId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  let supplierId = "";

  try {
    await prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: purchaseOrderId, userId: session.tenantId },
        include: { items: true },
      });

      if (!po) {
        throw new Error("Purchase order not found or access denied.");
      }

      if (po.status !== 'PENDING') {
        throw new Error("Only PENDING purchase orders can be deleted.");
      }

      if (po.items.some(item => item.receivedQuantity > 0)) {
        throw new Error("This purchase order already has received stock and cannot be deleted.");
      }

      supplierId = po.supplierId;

      // Delete associated price history
      await tx.purchasePriceHistory.deleteMany({
        where: {
          purchaseOrderItemId: {
            in: po.items.map(item => item.id),
          },
        },
      });

      await tx.purchaseOrder.delete({ where: { id: purchaseOrderId } });
    });

    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to delete purchase order:", error);
    return { error: errorMessage(error, "Failed to delete purchase order.") };
  }
}

/**
 * Books a delivery against a purchase order: raises stock, records how much of
 * each line has arrived, and charges the supplier for exactly what arrived.
 */
export async function receivePurchaseOrderItems(
  purchaseOrderId: string,
  receivedItems: { purchaseOrderItemId: string; receivedNow: number }[]
) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  const tenantId = session.tenantId;

  // Two entries naming the same line used to pass the over-receipt check
  // independently and each increment stock, while `receivedQuantity` recorded
  // only the last one. Aggregate first, then validate once per line.
  const requested = new Map<string, number>();
  for (const entry of receivedItems ?? []) {
    const quantity = Number(entry?.receivedNow);
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    if (!Number.isInteger(quantity)) {
      return { error: "Received quantities must be whole numbers." };
    }
    const id = entry.purchaseOrderItemId;
    requested.set(id, (requested.get(id) ?? 0) + quantity);
  }

  if (requested.size === 0) {
    return { error: "Enter the quantity received for at least one item." };
  }

  let supplierId = "";

  try {
    await prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id: purchaseOrderId, userId: tenantId },
        include: { items: true },
      });

      if (!po) throw new Error("Purchase order not found or access denied.");
      supplierId = po.supplierId;

      const lines = [...requested.entries()].map(([purchaseOrderItemId, receivedNow]) => {
        const poItem = po.items.find(i => i.id === purchaseOrderItemId);
        if (!poItem) {
          throw new Error(`Item with ID ${purchaseOrderItemId} not found in this purchase order.`);
        }
        const newReceivedQuantity = poItem.receivedQuantity + receivedNow;
        if (newReceivedQuantity > poItem.quantity) {
          throw new Error(`Cannot receive more items than ordered for ${poItem.id}.`);
        }
        return { poItem, receivedNow, newReceivedQuantity };
      });

      // Orders created before the ownership check existed may still reference
      // another tenant's product; refuse to touch their stock.
      await assertProductsBelongToTenant(tx, lines.map(line => line.poItem.productId), tenantId);

      for (const line of lines) {
        await tx.purchaseOrderItem.update({
          where: { id: line.poItem.id },
          data: { receivedQuantity: line.newReceivedQuantity },
        });

        await tx.product.updateMany({
          where: { id: line.poItem.productId, userId: tenantId },
          data: { stock: { increment: line.receivedNow } },
        });
      }

      // The supplier is owed for what actually arrived, not for what was ordered.
      const amountReceived = sumMoney(
        lines.map(line => roundMoney(line.poItem.costPrice * line.receivedNow))
      );
      if (amountReceived > 0) {
        await tx.supplier.update({
          where: { id: po.supplierId },
          data: { balance: { increment: amountReceived } },
        });
      }

      const updatedPoItems = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: purchaseOrderId },
      });

      const allItemsCompleted = updatedPoItems.every(
        item => item.receivedQuantity >= item.quantity
      );

      await tx.purchaseOrder.update({
        where: { id: purchaseOrderId },
        data: { status: allItemsCompleted ? 'COMPLETED' : 'PARTIALLY_RECEIVED' },
      });
    });

    revalidatePath(`/suppliers/${supplierId}`);
    revalidatePath('/inventory');
    return { success: true };
  } catch (error) {
    console.error("Failed to receive stock:", error);
    return { error: errorMessage(error, "An error occurred while receiving stock.") };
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
  const tenantId = session.tenantId;

  const validatedFields = SupplierPaymentSchema.safeParse(
    Object.fromEntries(formData.entries())
  );

  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, supplierId, notes } = validatedFields.data;
  const amount = roundMoney(validatedFields.data.amount);

  try {
    await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, userId: tenantId },
        select: { id: true },
      });
      if (!supplier) throw new Error("Supplier not found or access denied.");

      let amountDifference = amount;

      if (id) {
        const oldPayment = await tx.supplierPayment.findFirst({
          where: { id, userId: tenantId },
        });
        if (!oldPayment) throw new Error("Payment to update not found.");
        if (oldPayment.supplierId !== supplierId) throw new Error("Cannot change the supplier of a payment.");
        amountDifference = roundMoney(amount - oldPayment.amount);

        await tx.supplierPayment.update({
          where: { id },
          data: { amount, notes },
        });
      } else {
        await tx.supplierPayment.create({
          data: { supplierId, userId: tenantId, amount, notes },
        });
      }

      if (amountDifference !== 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: { balance: { decrement: amountDifference } },
        });
      }
    });

    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to save supplier payment:", error);
    return { error: errorMessage(error, "Failed to record payment.") };
  }
}

export async function deleteSupplierPayment(paymentId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  let supplierId = "";

  try {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.supplierPayment.findFirst({
        where: { id: paymentId, userId: session.tenantId },
      });
      if (!payment) throw new Error("Payment not found or access denied.");

      supplierId = payment.supplierId;

      await tx.supplier.update({
        where: { id: payment.supplierId },
        data: { balance: { increment: roundMoney(payment.amount) } }, // Reverse the payment
      });

      await tx.supplierPayment.delete({ where: { id: payment.id } });
    });

    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to delete supplier payment:", error);
    return { error: errorMessage(error, "Failed to delete payment.") };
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
  const tenantId = session.tenantId;

  const validatedFields = SupplierCreditSchema.safeParse(
    Object.fromEntries(formData.entries())
  );

  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, supplierId, reason } = validatedFields.data;
  const amount = roundMoney(validatedFields.data.amount);

  try {
    await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, userId: tenantId },
        select: { id: true },
      });
      if (!supplier) throw new Error("Supplier not found or access denied.");

      let amountDifference = amount;

      if (id) {
        const oldCredit = await tx.supplierCredit.findFirst({
          where: { id, userId: tenantId },
        });
        if (!oldCredit) throw new Error("Credit to update not found.");
        if (oldCredit.supplierId !== supplierId) throw new Error("Cannot change the supplier of a credit.");
        amountDifference = roundMoney(amount - oldCredit.amount);

        await tx.supplierCredit.update({
          where: { id },
          data: { amount, reason },
        });
      } else {
        await tx.supplierCredit.create({
          data: { supplierId, userId: tenantId, amount, reason },
        });
      }

      if (amountDifference !== 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: { balance: { increment: amountDifference } },
        });
      }
    });

    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to save supplier credit:", error);
    return { error: errorMessage(error, "Failed to add credit.") };
  }
}

export async function deleteSupplierCredit(creditId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  let supplierId = "";

  try {
    await prisma.$transaction(async (tx) => {
      const credit = await tx.supplierCredit.findFirst({
        where: { id: creditId, userId: session.tenantId },
      });
      if (!credit) throw new Error("Credit not found or access denied.");

      supplierId = credit.supplierId;

      await tx.supplier.update({
        where: { id: credit.supplierId },
        data: { balance: { decrement: roundMoney(credit.amount) } }, // Reverse the credit
      });

      await tx.supplierCredit.delete({ where: { id: credit.id } });
    });

    revalidatePath(`/suppliers/${supplierId}`);
    return { success: true };
  } catch (error) {
    console.error("Failed to delete supplier credit:", error);
    return { error: errorMessage(error, "Failed to delete credit.") };
  }
}
