import { z } from "zod";

import { roundMoney } from "@/lib/money";

/**
 * The same limits as blink-server (`validators/pos-customers.ts`, `pos-finance.ts`): a value the till lets
 * through but the server refuses would only come back later as a refused operation. Trimmed first, so a
 * name of spaces is empty. `limits.contract.test.ts` lists them.
 */
/** The customer's legal ids (NIF, NIS, RC, AI): at most 40 characters (the server's rule, kept apart from the pinned MONEY_LIMITS). */
export const LEGAL_ID_MAX = 40;

export const MONEY_LIMITS = { name: 190, phone: 40, email: 190, address: 300, notes: 500, reason: 190, description: 500, details: 500, personName: 60, categoryName: 80, amount: 999_999_999 } as const;

/** A positive amount that still is one at 2 decimals (0.004 would be recorded as 0) and fits the server's ceiling. */
const amountOf = (positive: string) =>
  z.coerce
    .number()
    .positive(positive)
    .finite()
    .max(MONEY_LIMITS.amount, "The amount is too large")
    .refine((n) => roundMoney(n) > 0, positive);

/**
 * The customer's credit ceiling. `FormData` only carries strings, so the raw value is normalised first:
 * a missing field is left `undefined` (the column is then left alone on an update), while an empty box
 * becomes `null`, which means "no limit". A limit of `0` means the customer may not take credit at all.
 */
const CreditLimitSchema = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return null;
      const parsed = Number(trimmed);
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  },
  z.number().nonnegative("Credit limit cannot be negative").finite("Credit limit must be a number").nullable().optional()
);

export const CustomerSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required").max(MONEY_LIMITS.name),
  phone: z.string().trim().max(MONEY_LIMITS.phone).optional(),
  email: z.string().trim().email("Invalid email").max(MONEY_LIMITS.email).optional().or(z.literal("")),
  address: z.string().trim().max(MONEY_LIMITS.address).optional(),
  nif: z.string().trim().max(LEGAL_ID_MAX).optional(),
  nis: z.string().trim().max(LEGAL_ID_MAX).optional(),
  rc: z.string().trim().max(LEGAL_ID_MAX).optional(),
  ai: z.string().trim().max(LEGAL_ID_MAX).optional(),
  creditLimit: CreditLimitSchema,
});

export const PaymentSchema = z.object({
  customerId: z.string().min(1, "Customer ID is required"),
  amount: amountOf("Payment amount must be positive"),
  notes: z.string().trim().max(MONEY_LIMITS.notes).optional(),
});

export const VoidPaymentSchema = z.object({
  paymentId: z.string().min(1),
  reason: z.string().trim().min(1, "Give a reason for voiding this entry.").max(MONEY_LIMITS.reason),
});

export const WriteOffSchema = z.object({
  customerId: z.string().min(1),
  amount: amountOf("The amount must be positive"),
  reason: z.string().trim().min(1, "Give a reason for the write-off.").max(MONEY_LIMITS.reason),
});

export const ExpenseSchema = z.object({
  id: z.string().optional(),
  description: z.string().trim().min(1, "Description is required").max(MONEY_LIMITS.description),
  amount: amountOf("Amount must be a positive number"),
  expenseDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(MONEY_LIMITS.personName),
});

export const IncomeEntrySchema = z.object({
  id: z.string().optional(),
  details: z.string().trim().min(1, "Details are required").max(MONEY_LIMITS.details),
  amount: amountOf("Amount must be a positive number"),
  entryDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(MONEY_LIMITS.personName),
});

export const CategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Category name is required").max(MONEY_LIMITS.categoryName),
});
