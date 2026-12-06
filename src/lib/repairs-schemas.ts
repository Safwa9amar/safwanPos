import { z } from "zod";

/**
 * The input rules of the repairs server actions, in one place so the browser can check the SAME rules before it queues a write
 * offline (a value the server would refuse must be refused while the customer is still at the counter, not hours later at sync).
 * The server actions import these; they must stay free of server-only code.
 */

const money = z.coerce.number().nonnegative().finite();
const optionalText = z
  .string()
  .trim()
  .max(190)
  .optional()
  .transform((v) => (v ? v : null));

export const IntakeSchema = z
  .object({
    customerId: z.string().optional(),
    customerName: z.string().trim().max(190).optional(),
    customerPhone: z.string().trim().max(190).optional(),
    deviceModel: z.string().trim().min(1, "Device model is required").max(190),
    imei: optionalText,
    reportedProblem: z.string().trim().min(1, "Describe the problem").max(190),
    deviceCondition: z.string().trim().max(2000).optional().transform((v) => v || null),
    accessories: optionalText,
    passcode: optionalText,
    notes: optionalText,
    estimatedCost: money.optional(),
    laborCost: money.optional(),
    boxNumber: z.coerce.number().int().nonnegative().optional(),
    warrantyDays: z.coerce.number().int().min(0).max(3650).default(0),
    deposit: money.default(0),
    depositMethod: z.enum(["CASH", "CARD"]).default("CASH"),
  })
  .refine((v) => v.customerId || (v.customerName && v.customerPhone), {
    message: "Pick a customer or enter a name and phone number.",
    path: ["customerName"],
  });

export const UpdateSchema = z.object({
  deviceModel: z.string().trim().min(1, "Device model is required").max(190),
  imei: optionalText,
  reportedProblem: z.string().trim().min(1, "Describe the problem").max(190),
  deviceCondition: z.string().trim().max(2000).optional().transform((v) => v || null),
  accessories: optionalText,
  passcode: optionalText,
  notes: optionalText,
  estimatedCost: money.nullable().optional(),
  laborCost: money,
  discount: money,
  boxNumber: z.coerce.number().int().nonnegative().nullable().optional(),
  warrantyDays: z.coerce.number().int().min(0).max(3650),
});

export const PartSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("inventory"),
    productId: z.string().min(1),
    quantity: z.coerce.number().positive().finite(),
    unitPrice: money.optional(),
  }),
  z.object({
    source: z.literal("manual"),
    description: z.string().trim().min(1, "Describe the part").max(190),
    quantity: z.coerce.number().positive().finite(),
    unitCost: money,
    unitPrice: money,
  }),
]);

export const CollectSchema = z.object({
  /** Taken at the counter now. Anything left goes on the customer's account. */
  amountNow: money,
  method: z.enum(["CASH", "CARD"]),
  dueDate: z.string().optional(),
  /** Refuse (the server answers `repair_credit_exceeded`) if more than this would go on the customer's account. Omit = no guard. */
  maxCredit: money.optional(),
});

export const DepositSchema = z.object({ amount: z.number().positive("Enter an amount").finite(), method: z.enum(["CASH", "CARD"]) });

export const PurchaseSchema = z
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

