"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { requireSession } from "@/lib/blink/session";
import {
  toCustomer,
  toCustomerWithDetails,
  type BalanceChangeDto,
  type Customer,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerListDto,
  type CustomerWithDetails,
  type StatementDto,
} from "@/lib/blink/types/customers";
import { roundMoney } from "@/lib/money";

/**
 * Customers live in blink-server (`/pos/customers`). The store comes from the
 * POS token — nothing here sends a tenant id. blink-server also enforces every
 * role gate; the checks below only give a friendly early message.
 */

/**
 * The customer's credit ceiling.
 *
 * `FormData` only carries strings, so the raw value is normalised first:
 * a missing field is left `undefined` (the column is then left alone on an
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
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  address: z.string().optional(),
  creditLimit: CreditLimitSchema,
});

/** Non-API failures (a `redirect()` to /login, programming errors) must propagate. */
function apiMessage(error: unknown, fallback: string): string {
  if (error instanceof BlinkApiError) return error.message || fallback;
  throw error;
}

function revalidateCustomer(id?: string) {
  revalidatePath("/customers");
  if (id) revalidatePath(`/customers/${id}`);
  revalidatePath("/debts");
}

export async function getCustomers(): Promise<
  { customers: Customer[]; totalDebt: number; error?: undefined } | { error: string; customers?: undefined; totalDebt?: undefined }
> {
  try {
    await requireSession();
    const res = await blinkFetch<CustomerListDto>("/pos/customers");
    return { customers: res.customers.map(toCustomer), totalDebt: roundMoney(res.total_debt) };
  } catch (error) {
    if (!(error instanceof BlinkApiError)) {
      if ((error as { name?: string })?.name === "AuthError") return { error: "User not authenticated" };
      throw error;
    }
    console.error(error);
    return { error: "Failed to fetch customers" };
  }
}

export async function getCustomerById(
  id: string
): Promise<{ customer: CustomerWithDetails; shopName: string | null; error?: undefined } | { error: string; customer?: undefined; shopName?: undefined }> {
  if (!id) return { error: "No customer was specified." };
  try {
    await requireSession();
    const dto = await blinkFetch<CustomerDetailDto>(`/pos/customers/${encodeURIComponent(id)}`);
    return { customer: toCustomerWithDetails(dto), shopName: dto.shop_name };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 404) {
      return { error: "Customer not found or access denied." };
    }
    if (!(error instanceof BlinkApiError)) {
      if ((error as { name?: string })?.name === "AuthError") return { error: "User not authenticated" };
      throw error;
    }
    console.error(error);
    return { error: "Failed to fetch customer details." };
  }
}

export async function upsertCustomer(formData: FormData) {
  try {
    await requireSession();
  } catch {
    return { message: "Authentication error." };
  }

  const values = Object.fromEntries(formData.entries());
  const validatedFields = CustomerSchema.safeParse(values);
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }

  const { id, ...data } = validatedFields.data;
  const body: Record<string, unknown> = {
    name: data.name,
    phone: data.phone ?? "",
    email: data.email ?? "",
    address: data.address ?? "",
  };
  // undefined → leave the limit alone; null → no limit; number → set (rounded).
  if (data.creditLimit !== undefined) {
    body.credit_limit = typeof data.creditLimit === "number" ? roundMoney(data.creditLimit) : null;
  }

  try {
    const res = await blinkFetch<{ customer: CustomerDto }>(
      id ? `/pos/customers/${encodeURIComponent(id)}` : "/pos/customers",
      { method: id ? "PATCH" : "POST", body }
    );
    revalidateCustomer(id);
    return { success: true as const, customer: toCustomer(res.customer) };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 404) {
      return { message: "Customer not found or access denied." };
    }
    if (error instanceof BlinkApiError && error.code === "email_taken") {
      return { errors: { email: [error.message] } };
    }
    console.error(error);
    return { message: apiMessage(error, "Failed to save customer.") };
  }
}

export async function deleteCustomer(customerId: string) {
  if (!customerId) return { error: "No customer was specified." };
  try {
    await blinkFetch(`/pos/customers/${encodeURIComponent(customerId)}`, { method: "DELETE" });
    revalidatePath("/customers");
    return { success: true as const };
  } catch (error) {
    return { error: apiMessage(error, "Failed to delete customer.") };
  }
}

const PaymentSchema = z.object({
  customerId: z.string().min(1, "Customer ID is required"),
  amount: z.coerce.number().positive("Payment amount must be positive"),
  notes: z.string().optional(),
});

export async function addPayment(formData: FormData) {
  const values = Object.fromEntries(formData.entries());
  const validatedFields = PaymentSchema.safeParse(values);
  if (!validatedFields.success) {
    return { errors: validatedFields.error.flatten().fieldErrors };
  }
  const { customerId, notes } = validatedFields.data;
  const amount = roundMoney(validatedFields.data.amount);

  try {
    // The balance changes inside one SQL function (row lock) on the server.
    await blinkFetch<BalanceChangeDto>(`/pos/customers/${encodeURIComponent(customerId)}/payments`, {
      method: "POST",
      body: { amount, notes: notes ?? null },
    });
    revalidateCustomer(customerId);
    return { success: true as const };
  } catch (error) {
    console.error("Failed to add payment:", error);
    return { error: apiMessage(error, "Failed to record payment.") };
  }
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
 * the same way: void the wrong entry and record the right one. Owner only
 * (enforced by blink-server).
 */
export async function voidPayment(input: { paymentId: string; reason: string }) {
  const parsed = VoidPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  }
  const { paymentId, reason } = parsed.data;

  try {
    const res = await blinkFetch<BalanceChangeDto>(`/pos/customers/payments/${encodeURIComponent(paymentId)}/void`, {
      method: "POST",
      body: { reason },
    });
    revalidateCustomer(res.customer_id);
    return { success: true as const };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 403) {
      return { error: "Only the shop owner can void a payment." };
    }
    console.error("Failed to void payment:", error);
    return { error: apiMessage(error, "Failed to void the payment.") };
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
 * Recorded as a write-off entry so it reduces the balance and shows in the
 * customer's history, but it is never money received and must not be counted
 * as takings. Owner only (enforced by blink-server).
 */
export async function writeOffDebt(input: { customerId: string; amount: number; reason: string }) {
  const parsed = WriteOffSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  }
  const { customerId, reason } = parsed.data;
  const amount = roundMoney(parsed.data.amount);

  try {
    await blinkFetch<BalanceChangeDto>(`/pos/customers/${encodeURIComponent(customerId)}/write-off`, {
      method: "POST",
      body: { amount, reason },
    });
    revalidateCustomer(customerId);
    return { success: true as const };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 403) {
      return { error: "Only the shop owner can write off a debt." };
    }
    console.error("Failed to write off debt:", error);
    return { error: apiMessage(error, "Failed to write off the debt.") };
  }
}

/** Records that someone has just sent this customer a payment reminder. */
export async function markCustomerReminded(customerId: string) {
  if (!customerId) return { error: "No customer was specified." };
  try {
    await blinkFetch(`/pos/customers/${encodeURIComponent(customerId)}/remind`, { method: "POST" });
    revalidatePath("/debts");
    revalidatePath(`/customers/${customerId}`);
    return { success: true as const };
  } catch (error) {
    return { error: apiMessage(error, "Customer not found or access denied.") };
  }
}

/**
 * A customer's account statement over an optional date range (`YYYY-MM-DD`,
 * both ends inclusive). Opening/closing balances come from blink-server so they
 * always reconcile with the stored balance.
 */
export async function getCustomerStatement(
  customerId: string,
  range: { from?: string; to?: string } = {}
): Promise<{ statement: StatementDto; error?: undefined } | { error: string; statement?: undefined }> {
  if (!customerId) return { error: "No customer was specified." };
  const day = /^\d{4}-\d{2}-\d{2}$/;
  try {
    const statement = await blinkFetch<StatementDto>(`/pos/customers/${encodeURIComponent(customerId)}/statement`, {
      query: {
        from: range.from && day.test(range.from) ? `${range.from}T00:00:00.000Z` : undefined,
        to: range.to && day.test(range.to) ? `${range.to}T23:59:59.999Z` : undefined,
      },
    });
    return { statement };
  } catch (error) {
    if (error instanceof BlinkApiError && error.status === 404) {
      return { error: "Customer not found or access denied." };
    }
    return { error: apiMessage(error, "Failed to load the statement.") };
  }
}
