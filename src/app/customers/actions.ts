"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getSession } from "@/lib/auth";
import { roundMoney } from "@/lib/money";

/**
 * Fields the browser may set on a customer.
 *
 * `userId` used to be one of them, which let any caller create or edit rows in
 * another tenant's book simply by posting a different id. The owning tenant is
 * now taken from the session on every call.
 */
/**
 * The customer's credit ceiling.
 *
 * `FormData` only carries strings, so the raw value is normalised first:
 * a missing field is left `undefined` (Prisma then skips the column on an
 * update), while an empty box becomes `null`, which means "no limit". A limit
 * of `0` is a different thing entirely — it means the customer may not take
 * credit at all — so the two must never collapse into one another.
 */
const CreditLimitSchema = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return null;
      const parsed = Number(trimmed);
      // A non-numeric string is passed through unchanged so that zod reports
      // "expected number" rather than silently becoming NaN.
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  },
  z
    .number()
    .nonnegative("Credit limit cannot be negative")
    .finite("Credit limit must be a number")
    .nullable()
    .optional()
);

const CustomerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal('')),
  address: z.string().optional(),
  creditLimit: CreditLimitSchema,
});

export async function getCustomers() {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  const tenantId = session.tenantId;

  try {
    const customers = await prisma.customer.findMany({
      where: { userId: tenantId },
      orderBy: { name: "asc" },
    });
    const totalDebt = await prisma.customer.aggregate({
        _sum: {
            balance: true,
        },
        where: {
            userId: tenantId,
            balance: {
                gt: 0,
            }
        }
    });
    return { customers, totalDebt: roundMoney(totalDebt._sum.balance || 0) };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch customers" };
  }
}

export async function getCustomerById(id: string) {
    const session = await getSession();
    if (!session) return { error: "User not authenticated" };
    if (!id) return { error: "No customer was specified." };

    try {
        const customer = await prisma.customer.findFirst({
            where: { id, userId: session.tenantId },
            include: {
                sales: {
                  include: {
                    items: {
                      include: {
                        product: {
                          select: { name: true, unit: true }
                        }
                      }
                    },
                    // The detail view renders the sale's customer name, so the
                    // relation has to be selected for the row to satisfy
                    // `SaleWithItemsAndCustomer`.
                    customer: {
                      select: { name: true }
                    }
                  },
                  orderBy: { saleDate: 'desc' }
                },
                repairJobs: {
                  select: {
                    id: true, ticketNumber: true, deviceModel: true, status: true,
                    finalCost: true, creditAmount: true, collectedAt: true,
                    dueDate: true, createdAt: true, updatedAt: true,
                  },
                  orderBy: { createdAt: 'desc' }
                },
                payments: {
                  // Who took the money, so the history can name the cashier
                  // rather than implying the owner received every payment.
                  include: {
                    cashier: { select: { name: true } },
                    voidedBy: { select: { name: true } }
                  },
                  orderBy: { paymentDate: 'desc' }
                }
            }
        });
        if (!customer) return { error: "Customer not found or access denied." };
        return { customer };
    } catch (error) {
        console.error(error);
        return { error: "Failed to fetch customer details." };
    }
}

export async function upsertCustomer(formData: FormData) {
  const session = await getSession();
  if (!session) return { message: "Authentication error." };
  const tenantId = session.tenantId;

  const values = Object.fromEntries(formData.entries());
  const validatedFields = CustomerSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { id, ...data } = validatedFields.data;
  if (typeof data.creditLimit === "number") {
    data.creditLimit = roundMoney(data.creditLimit);
  }

  try {
    if (id) {
        // Ensure the caller's tenant owns the customer record being updated.
        const existingCustomer = await prisma.customer.findFirst({
            where: { id, userId: tenantId },
            select: { id: true },
        });
        if (!existingCustomer) {
            return { message: "Customer not found or access denied."};
        }
    }
    const customer = await prisma.customer.upsert({
      where: { id: id || "" },
      update: data,
      create: { ...data, userId: tenantId },
    });
    revalidatePath("/customers");
    if(id) revalidatePath(`/customers/${id}`);
    return { success: true, customer };
  } catch (error) {
    console.error(error);
    return { message: "Failed to save customer." };
  }
}

export async function deleteCustomer(customerId: string) {
    const session = await getSession();
    if (!session) return { error: "User not authenticated" };
    if (!customerId) return { error: "No customer was specified." };

    try {
        const customer = await prisma.customer.findFirst({
            where: { id: customerId, userId: session.tenantId },
            select: { id: true, balance: true },
        });
        if (!customer) {
             return { error: "Customer not found or access denied." };
        }
        if (roundMoney(customer.balance) !== 0) {
            return { error: "Cannot delete customer with an outstanding balance."}
        }
        await prisma.customer.delete({ where: { id: customer.id }});
        revalidatePath('/customers');
        return { success: true };
    } catch (error) {
        if ((error as { code?: string }).code === 'P2003') {
            return { error: "Cannot delete customer with existing sales."}
        }
        console.error(error);
        return { error: "Failed to delete customer." };
    }
}

const PaymentSchema = z.object({
    customerId: z.string().min(1, "Customer ID is required"),
    amount: z.coerce.number().positive("Payment amount must be positive"),
    notes: z.string().optional(),
});

export async function addPayment(formData: FormData) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    const tenantId = session.tenantId;

    const values = Object.fromEntries(formData.entries());
    const validatedFields = PaymentSchema.safeParse(values);

    if (!validatedFields.success) {
        return { errors: validatedFields.error.flatten().fieldErrors };
    }

    const { customerId, notes } = validatedFields.data;
    const amount = roundMoney(validatedFields.data.amount);

    try {
        // Verify the caller's tenant owns the customer before adding a payment.
        const customer = await prisma.customer.findFirst({
            where: { id: customerId, userId: tenantId },
            select: { id: true },
        });
        if (!customer) {
            return { error: "Customer not found or access denied." };
        }

        await prisma.$transaction(async (tx) => {
            await tx.payment.create({
                data: {
                    customerId,
                    amount,
                    notes,
                    // `userId` scopes the row to the shop; `cashierId` records
                    // the individual who actually took the payment.
                    userId: tenantId,
                    cashierId: session.id
                }
            });

            // `decrement` is kept because it is atomic; the amount is rounded
            // to the cent above so the running balance cannot drift by more
            // than the float residue already stored on the column.
            await tx.customer.update({
                where: { id: customerId },
                data: {
                    balance: {
                        decrement: amount
                    }
                }
            });
        });

        revalidatePath("/customers");
        revalidatePath(`/customers/${customerId}`);
        revalidatePath("/debts");
        return { success: true };
    } catch (error) {
        console.error("Failed to add payment:", error);
        return { error: "Failed to record payment." };
    }
}

/**
 * Roles that may reverse money already on the books. A cashier can take a
 * payment, but voiding one or forgiving a debt is the owner's call — otherwise
 * the till could be short and the history would still balance.
 */
const OWNER_ROLES = ["ADMIN", "PHONE_REPAIR"] as const;

function isOwner(role: string) {
    return (OWNER_ROLES as readonly string[]).includes(role);
}

const VoidPaymentSchema = z.object({
    paymentId: z.string().min(1),
    reason: z.string().trim().min(1, "Give a reason for voiding this entry.").max(190),
});

/**
 * Cancels a payment or write-off recorded by mistake.
 *
 * The row is kept and marked void rather than deleted, so the history still
 * shows what was entered, when, and who corrected it. Editing an amount is done
 * the same way: void the wrong entry and record the right one.
 */
export async function voidPayment(input: { paymentId: string; reason: string }) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    if (!isOwner(session.role)) {
        return { error: "Only the shop owner can void a payment." };
    }

    const parsed = VoidPaymentSchema.safeParse(input);
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
    }
    const { paymentId, reason } = parsed.data;

    try {
        const payment = await prisma.$transaction(async (tx) => {
            const existing = await tx.payment.findFirst({
                where: { id: paymentId, userId: session.tenantId },
                select: { id: true, amount: true, customerId: true, voidedAt: true },
            });
            if (!existing) throw new DebtError("Payment not found or access denied.");

            // The `voidedAt: null` guard makes a double submit a no-op instead
            // of adding the amount back to the balance twice.
            const { count } = await tx.payment.updateMany({
                where: { id: existing.id, voidedAt: null },
                data: { voidedAt: new Date(), voidReason: reason, voidedById: session.id },
            });
            if (count === 0) throw new DebtError("This entry has already been voided.");

            await tx.customer.update({
                where: { id: existing.customerId },
                data: { balance: { increment: roundMoney(existing.amount) } },
            });
            return existing;
        });

        revalidatePath("/customers");
        revalidatePath(`/customers/${payment.customerId}`);
        revalidatePath("/debts");
        return { success: true };
    } catch (error) {
        if (error instanceof DebtError) return { error: error.message };
        console.error("Failed to void payment:", error);
        return { error: "Failed to void the payment." };
    }
}

const WriteOffSchema = z.object({
    customerId: z.string().min(1),
    amount: z.coerce.number().positive("The amount must be positive").finite(),
    reason: z.string().trim().min(1, "Give a reason for the write-off.").max(190),
});

/**
 * Forgives some or all of a customer's debt.
 *
 * Recorded as a `WRITE_OFF` entry so it reduces the balance and shows in the
 * customer's history, but it is never money received and must not be counted
 * as takings.
 */
export async function writeOffDebt(input: { customerId: string; amount: number; reason: string }) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    if (!isOwner(session.role)) {
        return { error: "Only the shop owner can write off a debt." };
    }

    const parsed = WriteOffSchema.safeParse(input);
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
    }
    const { customerId, reason } = parsed.data;
    const amount = roundMoney(parsed.data.amount);

    try {
        await prisma.$transaction(async (tx) => {
            const customer = await tx.customer.findFirst({
                where: { id: customerId, userId: session.tenantId },
                select: { id: true, balance: true },
            });
            if (!customer) throw new DebtError("Customer not found or access denied.");

            const balance = roundMoney(customer.balance);
            if (amount > balance) {
                throw new DebtError(
                    `You cannot write off more than the customer owes (${balance.toFixed(2)}).`
                );
            }

            await tx.payment.create({
                data: {
                    customerId,
                    amount,
                    kind: "WRITE_OFF",
                    notes: reason,
                    userId: session.tenantId,
                    cashierId: session.id,
                },
            });
            await tx.customer.update({
                where: { id: customerId },
                data: { balance: { decrement: amount } },
            });
        });

        revalidatePath("/customers");
        revalidatePath(`/customers/${customerId}`);
        revalidatePath("/debts");
        return { success: true };
    } catch (error) {
        if (error instanceof DebtError) return { error: error.message };
        console.error("Failed to write off debt:", error);
        return { error: "Failed to write off the debt." };
    }
}

/** Records that someone has just sent this customer a payment reminder. */
export async function markCustomerReminded(customerId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };
    if (!customerId) return { error: "No customer was specified." };

    const { count } = await prisma.customer.updateMany({
        where: { id: customerId, userId: session.tenantId },
        data: { lastRemindedAt: new Date() },
    });
    if (count === 0) return { error: "Customer not found or access denied." };

    revalidatePath("/debts");
    revalidatePath(`/customers/${customerId}`);
    return { success: true };
}

/** An expected, user-facing failure that should roll the transaction back. */
class DebtError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DebtError";
    }
}
