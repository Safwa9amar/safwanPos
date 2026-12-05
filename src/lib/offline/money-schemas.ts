import { z } from "zod";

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
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  address: z.string().optional(),
  creditLimit: CreditLimitSchema,
});

export const PaymentSchema = z.object({
  customerId: z.string().min(1, "Customer ID is required"),
  amount: z.coerce.number().positive("Payment amount must be positive"),
  notes: z.string().optional(),
});

export const VoidPaymentSchema = z.object({
  paymentId: z.string().min(1),
  reason: z.string().trim().min(1, "Give a reason for voiding this entry.").max(190),
});

export const WriteOffSchema = z.object({
  customerId: z.string().min(1),
  amount: z.coerce.number().positive("The amount must be positive").finite(),
  reason: z.string().trim().min(1, "Give a reason for the write-off.").max(190),
});

export const ExpenseSchema = z.object({
  id: z.string().optional(),
  description: z.string().min(1, "Description is required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  expenseDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

export const IncomeEntrySchema = z.object({
  id: z.string().optional(),
  details: z.string().min(1, "Details are required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  entryDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

export const CategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Category name is required"),
});
