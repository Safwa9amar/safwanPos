"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";

/**
 * Direct ("cash and carry") purchases.
 *
 * The tenant is resolved from the session cookie in every action. Passing the
 * owning `userId` in as an argument, as the previous version did, let any
 * signed-in caller log a purchase against another shop — raising that shop's
 * stock and, with `updateProduct`, overwriting its selling prices.
 */

/** Markup applied to cost when the operator asks for the selling price to follow. */
const DEFAULT_MARKUP = 1.2;

/** Message of a thrown `Error`, or `fallback` for anything else. */
function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export async function getDirectPurchases() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const purchases = await prisma.directPurchase.findMany({
      where: { userId: session.tenantId },
      include: {
        items: {
          include: {
            product: true
          }
        }
      },
      orderBy: { purchaseDate: 'desc' },
    });
    return { purchases };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch direct purchases." };
  }
}

const PurchaseSchema = z.object({
  storeName: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.coerce.number().positive(),
    costPrice: z.coerce.number().min(0),
    updateProduct: z.boolean(),
  })).min(1, "Purchase must have at least one item."),
});

export async function createDirectPurchase(
  items: { productId: string; quantity: number; costPrice: number, updateProduct: boolean }[],
  storeName?: string,
  notes?: string,
) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  const tenantId = session.tenantId;

  const validation = PurchaseSchema.safeParse({
    items,
    storeName,
    notes,
  });

  if (!validation.success) {
    console.error(validation.error.flatten().fieldErrors);
    return { error: "Invalid purchase data." };
  }

  const lines = validation.data.items.map(item => ({
    productId: item.productId,
    quantity: item.quantity,
    costPrice: roundMoney(item.costPrice),
    updateProduct: item.updateProduct,
  }));

  try {
    // Every product must belong to the caller: without this the stock (and,
    // with `updateProduct`, the selling price) of another tenant's product
    // could be rewritten by naming its id.
    const productIds = [...new Set(lines.map(line => line.productId))];
    const ownedProducts = await prisma.product.findMany({
      where: { id: { in: productIds }, userId: tenantId },
      select: { id: true },
    });
    if (ownedProducts.length !== productIds.length) {
      return { error: "One or more products were not found or do not belong to you." };
    }

    const totalCost = sumMoney(lines.map(line => roundMoney(line.costPrice * line.quantity)));

    await prisma.$transaction(async (tx) => {
      const purchase = await tx.directPurchase.create({
        data: {
          userId: tenantId,
          storeName: validation.data.storeName,
          notes: validation.data.notes,
          totalCost,
          items: {
            create: lines.map(line => ({
              productId: line.productId,
              quantity: line.quantity,
              costPrice: line.costPrice,
            }))
          }
        },
        include: {
          items: true
        }
      });

      for (const [index, line] of lines.entries()) {
        // Add to price history
        await tx.purchasePriceHistory.create({
          data: {
            productId: line.productId,
            price: line.costPrice,
            userId: tenantId,
            directPurchaseItemId: purchase.items[index].id,
          }
        });

        const updateData: { stock: { increment: number }, price?: number } = {
          stock: { increment: line.quantity }
        };

        if (line.updateProduct) {
          // Auto-update selling price with a 20% markup, rounded to the cent so
          // the catalogue never shows a price like 3.996.
          updateData.price = roundMoney(line.costPrice * DEFAULT_MARKUP);
        }

        await tx.product.updateMany({
          where: { id: line.productId, userId: tenantId },
          data: updateData
        });
      }
    });

    revalidatePath(`/purchases`);
    revalidatePath('/inventory');
    return { success: true };
  } catch (error) {
    console.error(error);
    return { error: errorMessage(error, "Failed to create direct purchase.") };
  }
}

/**
 * Deletes a direct purchase and reverses the stock it added.
 *
 * The reversal is refused when a line has since been sold down: previously the
 * decrement was unconditional, so receiving 10, selling 8 and then deleting the
 * purchase left the product at -8 units.
 */
export async function deleteDirectPurchase(purchaseId: string) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  const tenantId = session.tenantId;

  try {
    await prisma.$transaction(async (tx) => {
      const purchase = await tx.directPurchase.findFirst({
        where: { id: purchaseId, userId: tenantId },
        include: { items: true }
      });

      if (!purchase) {
        throw new Error("Purchase not found or access denied.");
      }

      // How much of each product this purchase would give back.
      const reversalByProduct = new Map<string, number>();
      for (const item of purchase.items) {
        reversalByProduct.set(
          item.productId,
          (reversalByProduct.get(item.productId) ?? 0) + item.quantity
        );
      }

      const products = await tx.product.findMany({
        where: { id: { in: [...reversalByProduct.keys()] }, userId: tenantId },
        select: { id: true, name: true, stock: true },
      });

      if (products.length !== reversalByProduct.size) {
        throw new Error("One or more products on this purchase no longer exist.");
      }

      for (const product of products) {
        const quantity = reversalByProduct.get(product.id) ?? 0;
        if (product.stock < quantity) {
          throw new Error(
            `Cannot delete this purchase: ${product.name} has only ${product.stock} in stock but ${quantity} would be removed. Adjust the stock first.`
          );
        }
      }

      // Delete associated price history entries
      await tx.purchasePriceHistory.deleteMany({
        where: {
          directPurchaseItemId: {
            in: purchase.items.map(item => item.id)
          }
        }
      });

      // Decrement stock for each product in the purchase
      for (const [productId, quantity] of reversalByProduct) {
        await tx.product.updateMany({
          where: { id: productId, userId: tenantId },
          data: { stock: { decrement: quantity } }
        });
      }

      await tx.directPurchase.delete({ where: { id: purchase.id } });
    });

    revalidatePath(`/purchases`);
    revalidatePath('/inventory');
    return { success: true };
  } catch (error) {
    console.error("Failed to delete purchase:", error);
    return { error: errorMessage(error, "Failed to delete purchase.") };
  }
}
