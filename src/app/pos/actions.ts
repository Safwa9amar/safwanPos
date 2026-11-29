"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PaymentType, Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";
import { parseDueDateInput } from "@/lib/debt-aging";

/**
 * What the browser is allowed to tell us about a sale.
 *
 * Note what is absent: prices. The client sends product ids and quantities
 * only; every price is read from the database inside the transaction. The
 * previous version trusted `item.price` from the posted cart, which meant a
 * cart parked overnight (they persist in `localStorage`) completed at
 * yesterday's price, and a tampered request could set any price at all.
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
  paymentType: z.nativeEnum(PaymentType),
  customerId: z.string().min(1).optional(),
  /** Amount the customer actually paid toward this sale. */
  amountPaid: z.number().nonnegative().finite().optional(),
  discount: z.number().nonnegative().finite().optional(),
  /** `YYYY-MM-DD`: when the unpaid part of a credit sale should be settled. */
  dueDate: z.string().optional(),
});

export type CompleteSaleInput = z.infer<typeof CompleteSaleSchema>;

export async function completeSale(input: CompleteSaleInput) {
  const session = await getSession();
  if (!session) {
    return { success: false as const, error: "You are not signed in." };
  }

  /*
   * The paywall has to be enforced here too, not only in the middleware.
   *
   * A Server Action is dispatched by action id and never passes through
   * middleware, so an expired shop could keep ringing up sales indefinitely
   * while every page redirected to /billing.
   */
  if (!session.subscriptionActive) {
    return {
      success: false as const,
      error: "This shop's subscription has ended. Renew it to continue selling.",
    };
  }

  const parsed = CompleteSaleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "Invalid sale.",
    };
  }

  const { items, paymentType, customerId, amountPaid, discount } = parsed.data;
  const tenantId = session.tenantId;

  let dueDate: Date | null = null;
  if (paymentType === "CREDIT" && parsed.data.dueDate) {
    dueDate = parseDueDateInput(parsed.data.dueDate);
    if (!dueDate) {
      return { success: false as const, error: "The due date is not a valid date." };
    }
    // Compared as calendar days in UTC, the same way the date is stored.
    const today = parseDueDateInput(new Date().toISOString().slice(0, 10))!;
    if (dueDate < today) {
      return { success: false as const, error: "The due date cannot be in the past." };
    }
  }

  // Merge duplicate lines so the stock guard below sees the true total demand
  // for each product rather than checking each line independently.
  const quantityByProduct = new Map<string, number>();
  for (const item of items) {
    quantityByProduct.set(
      item.productId,
      (quantityByProduct.get(item.productId) ?? 0) + item.quantity
    );
  }
  const productIds = [...quantityByProduct.keys()];

  try {
    const sale = await prisma.$transaction(async (tx) => {
      // Prices and stock are read inside the transaction so they cannot change
      // between the check and the decrement.
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, userId: tenantId },
        select: { id: true, name: true, price: true, stock: true },
      });

      if (products.length !== productIds.length) {
        throw new SaleError(
          "One or more products in the cart could not be found."
        );
      }

      const productById = new Map(products.map((p) => [p.id, p]));

      // Authoritative totals, computed from database prices.
      const lines = items.map((item) => {
        const product = productById.get(item.productId)!;
        return {
          productId: product.id,
          quantity: item.quantity,
          price: product.price,
          lineTotal: roundMoney(product.price * item.quantity),
        };
      });

      const totalAmount = sumMoney(lines.map((line) => line.lineTotal));

      // A discount larger than the sale produced a negative total, which for a
      // credit sale made `debt` negative and silently skipped the balance
      // update entirely.
      const appliedDiscount = Math.min(roundMoney(discount ?? 0), totalAmount);
      const finalAmount = roundMoney(totalAmount - appliedDiscount);

      /*
       * How much the customer actually paid.
       *
       * Cash and card sales are settled in full at the till, so the sale
       * records the sale value, not the banknote handed over. Change is
       * returned to the caller for display and is not persisted, which stops
       * cash reconciliation from counting the change as takings.
       *
       * A credit sale defaults to paying NOTHING. The previous code defaulted a
       * missing `amountPaid` to the full amount for every payment type, and the
       * dialog sent `undefined` whenever the deposit box was left blank or set
       * to zero. The result: the single most common credit transaction — goods
       * taken now, paid later — was stored as fully paid, the customer's
       * balance was never incremented, and the debt simply vanished.
       */
      const paidTowardSale =
        paymentType === "CREDIT"
          ? Math.min(roundMoney(amountPaid ?? 0), finalAmount)
          : finalAmount;

      const debt = roundMoney(finalAmount - paidTowardSale);

      if (paymentType === "CREDIT" && !customerId) {
        throw new SaleError("A credit sale needs a customer.");
      }

      let customer: {
        id: string;
        balance: number;
        creditLimit: number | null;
      } | null = null;
      if (paymentType === "CREDIT" && customerId) {
        customer = await tx.customer.findFirst({
          where: { id: customerId, userId: tenantId },
          select: { id: true, balance: true, creditLimit: true },
        });
        if (!customer) {
          throw new SaleError("Customer not found.");
        }

        /*
         * Credit ceiling.
         *
         * `balance` is what the customer already owes; `debt` is what this sale
         * would add. A null `creditLimit` means "no ceiling" — distinct from a
         * limit of 0, which means the customer may not take credit at all.
         * Both sides are rounded to the cent first so that float residue in the
         * running balance cannot reject a sale that lands exactly on the limit.
         */
        if (customer.creditLimit !== null && debt > 0) {
          const limit = roundMoney(customer.creditLimit);
          const newBalance = roundMoney(roundMoney(customer.balance) + debt);
          if (newBalance > limit) {
            throw new SaleError(
              `This sale would take the customer's balance to ${newBalance.toFixed(2)}, over their credit limit of ${limit.toFixed(2)}.`
            );
          }
        }
      }

      /*
       * Decrement stock with the availability check in the WHERE clause.
       *
       * The old code read stock, checked it in JavaScript, then issued an
       * unconditional `decrement`. Two terminals selling the last unit could
       * both pass the check and both decrement, leaving stock at -1 with the
       * same unit sold twice. Here the database itself refuses to take stock
       * below zero, and a zero row count aborts the whole transaction.
       */
      for (const [productId, quantity] of quantityByProduct) {
        const { count } = await tx.product.updateMany({
          where: {
            id: productId,
            userId: tenantId,
            stock: { gte: quantity },
          },
          data: { stock: { decrement: quantity } },
        });

        if (count === 0) {
          const product = productById.get(productId);
          throw new SaleError(
            `Not enough stock for ${product?.name ?? "this product"}. Available: ${product?.stock ?? 0}, requested: ${quantity}.`
          );
        }
      }

      const created = await tx.sale.create({
        data: {
          // `userId` is the owning tenant — it scopes the row to the shop.
          // `cashierId` is the individual who rang the sale up, so a receipt
          // can name the person at the till rather than the shop's owner.
          userId: tenantId,
          cashierId: session.id,
          totalAmount,
          discount: appliedDiscount,
          paymentType,
          customerId: paymentType === "CREDIT" ? customer!.id : null,
          amountPaid: paidTowardSale,
          // Only meaningful while something is owed on the sale.
          dueDate: debt > 0 ? dueDate : null,
          items: {
            create: lines.map((line) => ({
              productId: line.productId,
              quantity: line.quantity,
              price: line.price,
              discount: 0,
            })),
          },
        },
        select: { id: true },
      });

      if (customer && debt > 0) {
        await tx.customer.update({
          where: { id: customer.id },
          data: { balance: { increment: debt } },
        });
      }

      return { id: created.id, finalAmount };
    });

    revalidatePath("/pos");
    revalidatePath("/reports");
    revalidatePath("/inventory");
    revalidatePath("/stats");
    if (customerId) revalidatePath(`/customers/${customerId}`);

    const saleForClient = await prisma.sale.findUnique({
      where: { id: sale.id },
      include: {
        items: {
          include: { product: { select: { name: true, unit: true } } },
        },
        user: { select: { name: true, companyProfile: true } },
        cashier: { select: { name: true } },
        customer: { select: { name: true, phone: true } },
      },
    });

    // Change is derived for display only; it is never stored on the sale.
    const change =
      paymentType === "CASH" && amountPaid !== undefined
        ? Math.max(0, roundMoney(amountPaid - sale.finalAmount))
        : 0;

    return { success: true as const, sale: saleForClient, change };
  } catch (error) {
    if (error instanceof SaleError) {
      return { success: false as const, error: error.message };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      console.error("Sale completion failed:", error.code, error.message);
      return {
        success: false as const,
        error: "The sale could not be saved. Please try again.",
      };
    }
    console.error("Sale completion failed:", error);
    return {
      success: false as const,
      error: "The sale could not be completed. Please try again.",
    };
  }
}

/** An expected, user-facing failure that should roll the transaction back. */
class SaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SaleError";
  }
}
