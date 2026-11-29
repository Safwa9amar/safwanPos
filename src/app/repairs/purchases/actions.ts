"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { getSession, type SessionUser } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";
import { parseDueDateInput } from "@/lib/debt-aging";
import { isOpenStatus } from "@/lib/repairs";
import { parseImageDataUrl } from "@/lib/receipt-image";

/**
 * Parts bought from other stores.
 *
 * The store is a `Supplier`. Whatever is not paid on the day is added to the
 * supplier's balance, so it appears on the debts page and is settled through
 * the supplier's existing payment screen.
 */

const REPAIR_ROLES = ["ADMIN", "PHONE_REPAIR"];

async function repairSession(): Promise<SessionUser | { error: string }> {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!REPAIR_ROLES.includes(session.role)) return { error: "You do not have access to repairs." };
  return session;
}

class PurchaseError extends Error {}

function fail(error: unknown, fallback: string) {
  if (error instanceof PurchaseError) return { error: error.message };
  console.error(fallback, error);
  return { error: fallback };
}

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
    const [purchases, stores, openJobs] = await Promise.all([
      prisma.partPurchase.findMany({
        where: { userId: session.tenantId },
        include: {
          supplier: { select: { id: true, name: true, balance: true } },
          items: {
            include: {
              repairPart: {
                select: { id: true, unitPrice: true, job: { select: { id: true, ticketNumber: true, deviceModel: true } } },
              },
            },
          },
          receiptImage: { select: { id: true } },
          createdBy: { select: { name: true } },
        },
        orderBy: { purchaseDate: "desc" },
      }),
      prisma.supplier.findMany({
        where: { userId: session.tenantId },
        select: { id: true, name: true, phone: true, balance: true },
        orderBy: { name: "asc" },
      }),
      prisma.repairJob.findMany({
        where: { userId: session.tenantId, status: { notIn: ["COLLECTED", "CANCELLED"] } },
        select: { id: true, ticketNumber: true, deviceModel: true, customerName: true },
        orderBy: { ticketNumber: "desc" },
      }),
    ]);
    return { purchases, stores, openJobs };
  } catch (error) {
    return fail(error, "Failed to load part purchases.");
  }
}

export type PartPurchaseList = Extract<Awaited<ReturnType<typeof getPartPurchases>>, { purchases: unknown }>;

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

  let purchaseDate = new Date();
  if (data.purchaseDate) {
    const parsedDate = parseDueDateInput(data.purchaseDate);
    if (!parsedDate) return { error: "The purchase date is not a valid date." };
    purchaseDate = parsedDate;
  }

  const image = data.image ? parseImageDataUrl(data.image) : null;
  if (data.image && !image) return { error: "The receipt photo is not a supported image, or it is too large." };

  const items = data.items.map((item) => ({
    ...item,
    unitCost: roundMoney(item.unitCost),
    unitPrice: item.unitPrice === undefined ? undefined : roundMoney(item.unitPrice),
  }));
  const totalAmount = sumMoney(items.map((i) => i.quantity * i.unitCost));
  const amountPaid = roundMoney(data.amountPaid);
  if (amountPaid > totalAmount) {
    return { error: `The amount paid is more than the receipt total (${totalAmount.toFixed(2)}).` };
  }
  const unpaid = roundMoney(totalAmount - amountPaid);

  try {
    const result = await prisma.$transaction(async (tx) => {
      let supplierId = data.supplierId;
      if (supplierId) {
        const store = await tx.supplier.findFirst({
          where: { id: supplierId, userId: session.tenantId },
          select: { id: true },
        });
        if (!store) throw new PurchaseError("Store not found.");
      } else {
        const store = await tx.supplier.create({
          data: {
            name: data.newStoreName!,
            phone: data.newStorePhone ?? "",
            category: "Repair parts",
            userId: session.tenantId,
          },
          select: { id: true },
        });
        supplierId = store.id;
      }

      const jobIds = [...new Set(items.map((i) => i.repairJobId).filter(Boolean))] as string[];
      if (jobIds.length) {
        const jobs = await tx.repairJob.findMany({
          where: { id: { in: jobIds }, userId: session.tenantId },
          select: { id: true, status: true },
        });
        if (jobs.length !== jobIds.length) throw new PurchaseError("Repair job not found.");
        if (jobs.some((j) => !isOpenStatus(j.status))) {
          throw new PurchaseError("Parts can only be added to jobs that are still open.");
        }
      }

      const purchase = await tx.partPurchase.create({
        data: {
          userId: session.tenantId,
          supplierId,
          receiptNumber: data.receiptNumber,
          purchaseDate,
          totalAmount,
          amountPaid,
          notes: data.notes,
          scanData: data.scanData === undefined ? undefined : (data.scanData as Prisma.InputJsonValue),
          createdById: session.id,
          receiptImage: image ? { create: { mimeType: image.mimeType, data: image.base64 } } : undefined,
        },
        select: { id: true },
      });

      for (const item of items) {
        const created = await tx.partPurchaseItem.create({
          data: {
            purchaseId: purchase.id,
            description: item.description,
            quantity: item.quantity,
            unitCost: item.unitCost,
          },
          select: { id: true },
        });
        if (item.repairJobId) {
          await tx.repairPart.create({
            data: {
              jobId: item.repairJobId,
              description: item.description,
              quantity: item.quantity,
              unitCost: item.unitCost,
              unitPrice: item.unitPrice ?? item.unitCost,
              purchaseItemId: created.id,
            },
          });
        }
      }

      if (unpaid > 0) {
        await tx.supplier.update({
          where: { id: supplierId },
          data: { balance: { increment: unpaid } },
        });
      }
      return { purchaseId: purchase.id, jobIds, supplierId };
    });
    revalidateAll(result.jobIds);
    revalidatePath(`/suppliers/${result.supplierId}`);
    return { success: true as const, purchaseId: result.purchaseId };
  } catch (error) {
    return fail(error, "Failed to save the purchase.");
  }
}

/** Fits a receipt item that was bought without a job to an open job. */
export async function assignPurchaseItem(itemId: string, jobId: string, unitPrice: number) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  const price = z.number().nonnegative().finite().safeParse(unitPrice);
  if (!price.success) return { error: "Enter the price to charge." };

  try {
    await prisma.$transaction(async (tx) => {
      const item = await tx.partPurchaseItem.findFirst({
        where: { id: itemId, purchase: { userId: session.tenantId } },
        include: { repairPart: { select: { id: true } } },
      });
      if (!item) throw new PurchaseError("Item not found.");
      if (item.repairPart) throw new PurchaseError("This item is already fitted to a job.");
      const job = await tx.repairJob.findFirst({
        where: { id: jobId, userId: session.tenantId },
        select: { status: true },
      });
      if (!job) throw new PurchaseError("Repair job not found.");
      if (!isOpenStatus(job.status)) throw new PurchaseError("That job is closed.");
      await tx.repairPart.create({
        data: {
          jobId,
          description: item.description,
          quantity: item.quantity,
          unitCost: item.unitCost,
          unitPrice: roundMoney(price.data),
          purchaseItemId: item.id,
        },
      });
    });
    revalidateAll([jobId]);
    return { success: true as const };
  } catch (error) {
    return fail(error, "Failed to assign the part.");
  }
}

/**
 * Removes a purchase entered by mistake: its unpaid amount comes off the
 * store's balance and its parts come off open jobs. Refused once a part from it
 * has been charged on a collected job, because that bill is final.
 */
export async function deletePartPurchase(purchaseId: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    const jobIds = await prisma.$transaction(async (tx) => {
      const purchase = await tx.partPurchase.findFirst({
        where: { id: purchaseId, userId: session.tenantId },
        include: {
          items: { include: { repairPart: { include: { job: { select: { id: true, status: true } } } } } },
        },
      });
      if (!purchase) throw new PurchaseError("Purchase not found.");
      const parts = purchase.items.map((i) => i.repairPart).filter((p) => p !== null);
      if (parts.some((p) => !isOpenStatus(p.job.status))) {
        throw new PurchaseError("A part from this receipt was charged on a collected job, so it cannot be deleted.");
      }
      await tx.repairPart.deleteMany({ where: { id: { in: parts.map((p) => p.id) } } });
      const unpaid = roundMoney(purchase.totalAmount - purchase.amountPaid);
      if (unpaid > 0) {
        await tx.supplier.update({
          where: { id: purchase.supplierId },
          data: { balance: { decrement: unpaid } },
        });
      }
      await tx.partPurchase.delete({ where: { id: purchase.id } });
      return parts.map((p) => p.job.id);
    });
    revalidateAll(jobIds);
    return { success: true as const };
  } catch (error) {
    return fail(error, "Failed to delete the purchase.");
  }
}

/** The stored receipt photo, as a data URL for display. */
export async function getReceiptImage(purchaseId: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  const image = await prisma.receiptImage.findFirst({
    where: { purchaseId, purchase: { userId: session.tenantId } },
    select: { mimeType: true, data: true },
  });
  if (!image) return { error: "No photo was saved for this receipt." };
  return { dataUrl: `data:${image.mimeType};base64,${image.data}` };
}
