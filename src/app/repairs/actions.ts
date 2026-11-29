"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { blinkFetch } from "@/lib/blink/client";
import { actionError, repairSession, type Result } from "@/lib/blink/repairs-api";
import {
  toDetail,
  toFormOptions,
  toListItem,
  type RepairFormOptions,
  type RepairJobDetail,
  type RepairJobListItem,
} from "@/lib/blink/types/repairs";

export type { RepairJobDetail, RepairJobListItem };

/**
 * Repairs are the owner's side of the shop: owner / manager and the repair technician only.
 * Every action checks the role (a Server Action never passes through middleware) and blink-server
 * enforces the same gate and every business rule — closed jobs, stock, credit limit, paid totals —
 * inside one transaction (`/pos/repairs/*`).
 */

function revalidateJob(jobId?: string, customerId?: string | null) {
  revalidatePath("/repairs");
  if (jobId) revalidatePath(`/repairs/${jobId}`);
  if (customerId) {
    revalidatePath(`/customers/${customerId}`);
    revalidatePath("/customers");
    revalidatePath("/debts");
  }
}

const money = z.coerce.number().nonnegative().finite();
const optionalText = z
  .string()
  .trim()
  .max(190)
  .optional()
  .transform((v) => (v ? v : null));

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function getRepairJobs() {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    const { jobs } = await blinkFetch<{ jobs: Record<string, unknown>[] }>("/pos/repairs");
    return { jobs: jobs.map(toListItem) };
  } catch (error) {
    return actionError(error, "Failed to fetch repair jobs.");
  }
}

export async function getRepairJob(id: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    const { job } = await blinkFetch<{ job: Record<string, unknown> }>(`/pos/repairs/${encodeURIComponent(id)}`);
    return { job: toDetail(job) };
  } catch (error) {
    return actionError(error, "Failed to fetch the repair job.");
  }
}

/** Customers and stock the intake and parts forms pick from. */
export async function getRepairFormOptions(): Promise<(RepairFormOptions & { error?: undefined }) | { error: string }> {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    return toFormOptions(await blinkFetch("/pos/repairs/options"));
  } catch (error) {
    return actionError(error, "Failed to load the form options.");
  }
}

// ---------------------------------------------------------------------------
// Intake
// ---------------------------------------------------------------------------

const IntakeSchema = z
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

export type IntakeInput = z.input<typeof IntakeSchema>;

export async function createRepairJob(input: IntakeInput): Promise<Result<{ jobId: string }>> {
  const session = await repairSession();
  if ("error" in session) return session;

  const parsed = IntakeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid job." };
  const d = parsed.data;

  try {
    // A typed phone that matches an existing customer reuses that record; a new one is created inline.
    const { job_id } = await blinkFetch<{ job_id: string }>("/pos/repairs", {
      method: "POST",
      body: {
        customer_id: d.customerId || undefined,
        customer_name: d.customerName || undefined,
        customer_phone: d.customerPhone || undefined,
        device_model: d.deviceModel,
        imei: d.imei,
        reported_problem: d.reportedProblem,
        device_condition: d.deviceCondition,
        accessories: d.accessories,
        passcode: d.passcode,
        notes: d.notes,
        estimated_cost: d.estimatedCost,
        labor_cost: d.laborCost,
        box_number: d.boxNumber,
        warranty_days: d.warrantyDays,
        deposit: d.deposit,
        deposit_method: d.depositMethod.toLowerCase(),
      },
    });
    revalidateJob(job_id, d.customerId);
    return { success: true, jobId: job_id };
  } catch (error) {
    return actionError(error, "Failed to save the repair job.");
  }
}

const UpdateSchema = z.object({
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

export type UpdateRepairInput = z.input<typeof UpdateSchema>;

export async function updateRepairJob(id: string, input: UpdateRepairInput): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  const parsed = UpdateSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid job." };
  const d = parsed.data;

  try {
    // Charges are fixed once the customer has paid and left (the server refuses a change); the
    // warranty period and notes can still be corrected.
    await blinkFetch(`/pos/repairs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: {
        device_model: d.deviceModel,
        imei: d.imei,
        reported_problem: d.reportedProblem,
        device_condition: d.deviceCondition,
        accessories: d.accessories,
        passcode: d.passcode,
        notes: d.notes,
        estimated_cost: d.estimatedCost ?? null,
        labor_cost: d.laborCost,
        discount: d.discount,
        box_number: d.boxNumber ?? null,
        warranty_days: d.warrantyDays,
      },
    });
    revalidateJob(id);
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to update the repair job.");
  }
}

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

export async function setRepairStatus(id: string, status: string, note?: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  try {
    await blinkFetch(`/pos/repairs/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: { status, note: note?.trim().slice(0, 190) || undefined },
    });
    revalidateJob(id);
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to change the status.");
  }
}

export async function addRepairNote(id: string, note: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  const text = note.trim().slice(0, 190);
  if (!text) return { error: "The note is empty." };
  try {
    await blinkFetch(`/pos/repairs/${encodeURIComponent(id)}/events`, { method: "POST", body: { note: text } });
    revalidateJob(id);
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to add the note.");
  }
}

/** Records that the customer was told the device is ready. */
export async function markRepairNotified(id: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  try {
    await blinkFetch(`/pos/repairs/${encodeURIComponent(id)}/notified`, { method: "POST" });
    revalidateJob(id);
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to record the notification.");
  }
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

const PartSchema = z.discriminatedUnion("source", [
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

export type AddPartInput = z.input<typeof PartSchema>;

export async function addRepairPart(jobId: string, input: AddPartInput): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  const parsed = PartSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid part." };
  const part = parsed.data;

  try {
    // Inventory parts take stock atomically (so two jobs cannot both take the last unit).
    await blinkFetch(`/pos/repairs/${encodeURIComponent(jobId)}/parts`, {
      method: "POST",
      body:
        part.source === "inventory"
          ? { source: "inventory", product_id: part.productId, quantity: part.quantity, unit_price: part.unitPrice }
          : { source: "manual", description: part.description, quantity: part.quantity, unit_cost: part.unitCost, unit_price: part.unitPrice },
    });
    revalidateJob(jobId);
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to add the part.");
  }
}

/**
 * Takes a part off a job. Stock it came from goes back on the shelf; a part
 * bought on a receipt stays on that receipt, free to assign to another job.
 */
export async function removeRepairPart(partId: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  try {
    await blinkFetch(`/pos/repairs/parts/${encodeURIComponent(partId)}`, { method: "DELETE" });
    revalidatePath("/repairs");
    revalidatePath("/repairs/[id]", "page");
    revalidatePath("/inventory");
    revalidatePath("/repairs/purchases");
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to remove the part.");
  }
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

export async function addRepairDeposit(
  jobId: string,
  input: { amount: number; method: "CASH" | "CARD" }
): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  const parsed = z
    .object({ amount: z.number().positive("Enter an amount").finite(), method: z.enum(["CASH", "CARD"]) })
    .safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid deposit." };

  try {
    await blinkFetch(`/pos/repairs/${encodeURIComponent(jobId)}/payments`, {
      method: "POST",
      body: { amount: parsed.data.amount, method: parsed.data.method.toLowerCase() },
    });
    revalidateJob(jobId);
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to record the deposit.");
  }
}

const CollectSchema = z.object({
  /** Taken at the counter now. Anything left goes on the customer's account. */
  amountNow: money,
  method: z.enum(["CASH", "CARD"]),
  dueDate: z.string().optional(),
});

export type CollectInput = z.input<typeof CollectSchema>;

/**
 * Hands the device back and settles the bill.
 *
 * Whatever is not paid now is put on the customer's account with a due date,
 * exactly like a credit sale, subject to their credit limit. A deposit larger
 * than the bill is refunded. The unlock code is wiped: it is no longer needed
 * and should not sit in the database.
 */
export async function collectRepair(jobId: string, input: CollectInput): Promise<Result<{ credit: number; refund: number }>> {
  const session = await repairSession();
  if ("error" in session) return session;
  const parsed = CollectSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid payment." };

  try {
    const out = await blinkFetch<{ credit: number; refund: number }>(`/pos/repairs/${encodeURIComponent(jobId)}/collect`, {
      method: "POST",
      body: {
        amount_now: parsed.data.amountNow,
        method: parsed.data.method.toLowerCase(),
        due_date: parsed.data.dueDate || undefined,
      },
    });
    // The job's customer may have a new balance: refresh their pages too.
    revalidateJob(jobId);
    revalidatePath("/customers", "layout");
    revalidatePath("/debts");
    return { success: true, credit: out.credit, refund: out.refund };
  } catch (error) {
    return actionError(error, "Failed to collect the repair.");
  }
}

// ---------------------------------------------------------------------------
// Warranty and deletion
// ---------------------------------------------------------------------------

/**
 * Opens a new job for a device that came back under warranty, linked to the
 * original. Labour starts at zero; parts are still recorded so their cost is
 * known.
 */
export async function openWarrantyJob(originalId: string, problem: string): Promise<Result<{ jobId: string }>> {
  const session = await repairSession();
  if ("error" in session) return session;
  const reportedProblem = problem.trim().slice(0, 190);
  if (!reportedProblem) return { error: "Describe the problem." };

  try {
    const { job_id } = await blinkFetch<{ job_id: string }>(`/pos/repairs/${encodeURIComponent(originalId)}/warranty`, {
      method: "POST",
      body: { problem: reportedProblem },
    });
    revalidateJob(originalId);
    return { success: true, jobId: job_id };
  } catch (error) {
    return actionError(error, "Failed to open the warranty job.");
  }
}

/**
 * Deletes a job entered by mistake. Refused once money has changed hands or
 * the device has been collected; cancel the job instead so the record stays.
 */
export async function deleteRepairJob(jobId: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  try {
    await blinkFetch(`/pos/repairs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
    revalidatePath("/repairs");
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return actionError(error, "Failed to delete the repair job.");
  }
}
