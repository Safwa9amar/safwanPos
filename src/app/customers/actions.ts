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
const CustomerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal('')),
  address: z.string().optional(),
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
                payments: {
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
                    userId: tenantId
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
        return { success: true };
    } catch (error) {
        console.error("Failed to add payment:", error);
        return { error: "Failed to record payment." };
    }
}
