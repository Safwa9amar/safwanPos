"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@prisma/client";

import prisma from "@/lib/prisma";
import { getSession, type SessionUser } from "@/lib/auth";
import { roundMoney } from "@/lib/money";
import { defaultDueDate, parseDueDateInput } from "@/lib/debt-aging";
import {
  SETTABLE_STATUSES,
  computeRepairTotals,
  isOpenStatus,
  warrantyStatus,
} from "@/lib/repairs";

/**
 * Repairs are the owner's side of the shop: the route is limited to ADMIN and
 * PHONE_REPAIR in the middleware, and because a Server Action never passes
 * through middleware, every action here checks the role again.
 */
const REPAIR_ROLES = ["ADMIN", "PHONE_REPAIR"];

type Result<T = object> = ({ success: true } & T) | { success?: false; error: string };

async function repairSession(): Promise<SessionUser | { error: string }> {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!REPAIR_ROLES.includes(session.role)) {
    return { error: "You do not have access to repairs." };
  }
  return session;
}

/** An expected, user-facing failure that should roll the transaction back. */
class RepairError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepairError";
  }
}

function fail(error: unknown, fallback: string): { error: string } {
  if (error instanceof RepairError) return { error: error.message };
  console.error(fallback, error);
  return { error: fallback };
}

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

/** The job, checked to belong to the caller's shop. */
async function findJob(tx: Prisma.TransactionClient, id: string, tenantId: string) {
  const job = await tx.repairJob.findFirst({ where: { id, userId: tenantId } });
  if (!job) throw new RepairError("Repair job not found or access denied.");
  return job;
}

function assertOpen(job: { status: string }) {
  if (!isOpenStatus(job.status)) {
    throw new RepairError("This job is closed. Reopen it as a warranty job to change it.");
  }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const listInclude = {
  parts: { select: { quantity: true, unitCost: true, unitPrice: true } },
  payments: { select: { kind: true, amount: true } },
} satisfies Prisma.RepairJobInclude;

export type RepairJobListItem = Awaited<ReturnType<typeof loadJobs>>[number];

async function loadJobs(tenantId: string) {
  const jobs = await prisma.repairJob.findMany({
    where: { userId: tenantId },
    include: listInclude,
    orderBy: { createdAt: "desc" },
  });
  const now = new Date();
  return jobs.map(({ parts, payments, passcode: _passcode, ...job }) => ({
    ...job,
    totals: computeRepairTotals({ ...job, parts, payments }),
    warranty: warrantyStatus(job, now),
  }));
}

export async function getRepairJobs() {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    return { jobs: await loadJobs(session.tenantId) };
  } catch (error) {
    return fail(error, "Failed to fetch repair jobs.");
  }
}

export async function getRepairJob(id: string) {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  try {
    const job = await prisma.repairJob.findFirst({
      where: { id, userId: session.tenantId },
      include: {
        customer: { select: { id: true, name: true, phone: true, balance: true, creditLimit: true } },
        events: {
          include: { by: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
        parts: {
          include: {
            product: { select: { name: true } },
            purchaseItem: {
              select: {
                purchase: {
                  select: { id: true, receiptNumber: true, supplier: { select: { name: true } } },
                },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        },
        payments: {
          include: { cashier: { select: { name: true } } },
          orderBy: { createdAt: "asc" },
        },
        warrantyOf: { select: { id: true, ticketNumber: true } },
        warrantyReturns: { select: { id: true, ticketNumber: true, status: true, createdAt: true } },
      },
    });
    if (!job) return { error: "Repair job not found or access denied." };
    return {
      job: {
        ...job,
        totals: computeRepairTotals(job),
        warranty: warrantyStatus(job),
      },
    };
  } catch (error) {
    return fail(error, "Failed to fetch the repair job.");
  }
}

export type RepairJobDetail = Extract<Awaited<ReturnType<typeof getRepairJob>>, { job: unknown }>["job"];

/** Customers and stock the intake and parts forms pick from. */
export async function getRepairFormOptions() {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  const [customers, products] = await Promise.all([
    prisma.customer.findMany({
      where: { userId: session.tenantId },
      select: { id: true, name: true, phone: true, balance: true, creditLimit: true },
      orderBy: { name: "asc" },
    }),
    prisma.product.findMany({
      where: { userId: session.tenantId, stock: { gt: 0 } },
      select: {
        id: true,
        name: true,
        price: true,
        stock: true,
        priceHistory: { select: { price: true }, orderBy: { purchaseDate: "desc" }, take: 1 },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  return {
    customers,
    products: products.map(({ priceHistory, ...p }) => ({
      ...p,
      lastCost: priceHistory[0]?.price ?? 0,
    })),
  };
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

const phoneDigits = (phone: string) => phone.replace(/\D/g, "");

/**
 * Finds the customer the job belongs to, creating them if they are new.
 * A typed phone number that matches an existing customer reuses that record,
 * so the same person is not split across two accounts.
 */
async function resolveCustomer(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { customerId?: string; customerName?: string; customerPhone?: string }
) {
  if (input.customerId) {
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, userId: tenantId },
      select: { id: true, name: true, phone: true },
    });
    if (!customer) throw new RepairError("Customer not found.");
    return customer;
  }
  const digits = phoneDigits(input.customerPhone!);
  if (digits.length >= 6) {
    const candidates = await tx.customer.findMany({
      where: { userId: tenantId, phone: { not: null } },
      select: { id: true, name: true, phone: true },
    });
    const match = candidates.find((c) => {
      const d = phoneDigits(c.phone!);
      // Compare the last 9 digits so 0661... and +213661... match.
      return d.length >= 6 && d.slice(-9) === digits.slice(-9);
    });
    if (match) return match;
  }
  return tx.customer.create({
    data: { name: input.customerName!, phone: input.customerPhone!, userId: tenantId },
    select: { id: true, name: true, phone: true },
  });
}

async function nextTicketNumber(tx: Prisma.TransactionClient, tenantId: string) {
  const { _max } = await tx.repairJob.aggregate({
    where: { userId: tenantId },
    _max: { ticketNumber: true },
  });
  return (_max.ticketNumber ?? 0) + 1;
}

/**
 * Runs `fn` again when two jobs raced for the same ticket number. The unique
 * index on (userId, ticketNumber) is what actually prevents the duplicate.
 */
async function withTicketRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const isTicketClash =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (!isTicketClash || attempt >= 4) throw error;
    }
  }
}

export async function createRepairJob(input: IntakeInput): Promise<Result<{ jobId: string }>> {
  const session = await repairSession();
  if ("error" in session) return session;

  const parsed = IntakeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid job." };
  const { customerId, customerName, customerPhone, deposit, depositMethod, ...fields } = parsed.data;

  try {
    const job = await withTicketRetry(() =>
      prisma.$transaction(async (tx) => {
        const customer = await resolveCustomer(tx, session.tenantId, {
          customerId,
          customerName,
          customerPhone,
        });
        const created = await tx.repairJob.create({
          data: {
            ...fields,
            laborCost: roundMoney(fields.laborCost ?? 0),
            estimatedCost: fields.estimatedCost === undefined ? null : roundMoney(fields.estimatedCost),
            ticketNumber: await nextTicketNumber(tx, session.tenantId),
            status: "RECEIVED",
            customerId: customer.id,
            customerName: customer.name,
            customerPhone: customer.phone ?? customerPhone ?? "",
            userId: session.tenantId,
            events: { create: { status: "RECEIVED", byId: session.id } },
          },
          select: { id: true, customerId: true },
        });
        if (deposit > 0) {
          await tx.repairPayment.create({
            data: {
              jobId: created.id,
              kind: "DEPOSIT",
              amount: roundMoney(deposit),
              method: depositMethod,
              userId: session.tenantId,
              cashierId: session.id,
            },
          });
        }
        return created;
      })
    );
    revalidateJob(job.id, job.customerId);
    return { success: true, jobId: job.id };
  } catch (error) {
    return fail(error, "Failed to save the repair job.");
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
  const data = parsed.data;

  try {
    const job = await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, id, session.tenantId);
      // Charges are fixed once the customer has paid and left; the warranty
      // period and notes can still be corrected.
      const closed = !isOpenStatus(job.status);
      if (closed && (roundMoney(data.laborCost) !== roundMoney(job.laborCost) || roundMoney(data.discount) !== roundMoney(job.discount))) {
        throw new RepairError("The charges of a collected job cannot be changed.");
      }
      await tx.repairJob.update({
        where: { id: job.id },
        data: {
          ...data,
          laborCost: roundMoney(data.laborCost),
          discount: roundMoney(data.discount),
          estimatedCost: data.estimatedCost == null ? null : roundMoney(data.estimatedCost),
          boxNumber: data.boxNumber ?? null,
        },
      });
      return job;
    });
    revalidateJob(job.id);
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to update the repair job.");
  }
}

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

export async function setRepairStatus(id: string, status: string, note?: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  if (!(SETTABLE_STATUSES as string[]).includes(status)) {
    return { error: "Use Collect to hand the device back." };
  }
  try {
    const job = await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, id, session.tenantId);
      if (job.status === "COLLECTED") {
        throw new RepairError("This device has already been collected.");
      }
      if (job.status === status) return job;
      await tx.repairJob.update({
        where: { id: job.id },
        data: {
          status,
          readyAt: status === "READY" ? new Date() : job.readyAt,
          events: { create: { status, note: note?.trim().slice(0, 190) || null, byId: session.id } },
        },
      });
      return job;
    });
    revalidateJob(job.id);
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to change the status.");
  }
}

export async function addRepairNote(id: string, note: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  const text = note.trim().slice(0, 190);
  if (!text) return { error: "The note is empty." };
  try {
    const job = await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, id, session.tenantId);
      await tx.repairStatusEvent.create({
        data: { jobId: job.id, status: job.status, note: text, byId: session.id },
      });
      return job;
    });
    revalidateJob(job.id);
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to add the note.");
  }
}

/** Records that the customer was told the device is ready. */
export async function markRepairNotified(id: string): Promise<Result> {
  const session = await repairSession();
  if ("error" in session) return session;
  try {
    const job = await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, id, session.tenantId);
      await tx.repairJob.update({
        where: { id: job.id },
        data: {
          notifiedAt: new Date(),
          events: { create: { status: job.status, note: "Customer notified", byId: session.id } },
        },
      });
      return job;
    });
    revalidateJob(job.id);
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to record the notification.");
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
    await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, jobId, session.tenantId);
      assertOpen(job);

      if (part.source === "manual") {
        await tx.repairPart.create({
          data: {
            jobId: job.id,
            description: part.description,
            quantity: part.quantity,
            unitCost: roundMoney(part.unitCost),
            unitPrice: roundMoney(part.unitPrice),
          },
        });
        return;
      }

      const product = await tx.product.findFirst({
        where: { id: part.productId, userId: session.tenantId },
        select: {
          id: true,
          name: true,
          price: true,
          stock: true,
          priceHistory: { select: { price: true }, orderBy: { purchaseDate: "desc" }, take: 1 },
        },
      });
      if (!product) throw new RepairError("Product not found.");
      // Stock guard in the WHERE clause, as in `completeSale`, so two jobs
      // cannot both take the last unit.
      const { count } = await tx.product.updateMany({
        where: { id: product.id, stock: { gte: part.quantity } },
        data: { stock: { decrement: part.quantity } },
      });
      if (count === 0) {
        throw new RepairError(`Not enough ${product.name} in stock (${product.stock} left).`);
      }
      await tx.repairPart.create({
        data: {
          jobId: job.id,
          description: product.name,
          quantity: part.quantity,
          unitCost: roundMoney(product.priceHistory[0]?.price ?? 0),
          unitPrice: roundMoney(part.unitPrice ?? product.price),
          productId: product.id,
        },
      });
    });
    revalidateJob(jobId);
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to add the part.");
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
    const jobId = await prisma.$transaction(async (tx) => {
      const part = await tx.repairPart.findFirst({
        where: { id: partId, job: { userId: session.tenantId } },
        include: { job: { select: { id: true, status: true } } },
      });
      if (!part) throw new RepairError("Part not found.");
      assertOpen(part.job);
      if (part.productId) {
        await tx.product.update({
          where: { id: part.productId },
          data: { stock: { increment: part.quantity } },
        });
      }
      await tx.repairPart.delete({ where: { id: part.id } });
      return part.job.id;
    });
    revalidateJob(jobId);
    revalidatePath("/inventory");
    revalidatePath("/repairs/purchases");
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to remove the part.");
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
    await prisma.$transaction(async (tx) => {
      const job = await findJob(tx, jobId, session.tenantId);
      assertOpen(job);
      await tx.repairPayment.create({
        data: {
          jobId: job.id,
          kind: "DEPOSIT",
          amount: roundMoney(parsed.data.amount),
          method: parsed.data.method,
          userId: session.tenantId,
          cashierId: session.id,
        },
      });
    });
    revalidateJob(jobId);
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to record the deposit.");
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
  const { method } = parsed.data;
  const amountNow = roundMoney(parsed.data.amountNow);

  let dueDate: Date | null = null;
  if (parsed.data.dueDate) {
    dueDate = parseDueDateInput(parsed.data.dueDate);
    if (!dueDate) return { error: "The due date is not a valid date." };
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const job = await tx.repairJob.findFirst({
        where: { id: jobId, userId: session.tenantId },
        include: listInclude,
      });
      if (!job) throw new RepairError("Repair job not found or access denied.");
      assertOpen(job);

      const totals = computeRepairTotals(job);
      const owing = totals.balanceDue;
      let refund = 0;
      let credit = 0;

      if (owing < 0) {
        refund = -owing;
        if (amountNow > 0) throw new RepairError("Nothing is owed: the deposit covers the bill.");
      } else {
        if (amountNow > owing) {
          throw new RepairError(`Only ${owing.toFixed(2)} is owed.`);
        }
        credit = roundMoney(owing - amountNow);
      }

      if (credit > 0) {
        if (!job.customerId) {
          throw new RepairError("Link this job to a customer to leave part of the bill on credit.");
        }
        const customer = await tx.customer.findFirst({
          where: { id: job.customerId, userId: session.tenantId },
          select: { balance: true, creditLimit: true },
        });
        if (!customer) throw new RepairError("Customer not found.");
        if (customer.creditLimit !== null) {
          const newBalance = roundMoney(roundMoney(customer.balance) + credit);
          if (newBalance > roundMoney(customer.creditLimit)) {
            throw new RepairError(
              `This would take the customer's balance to ${newBalance.toFixed(2)}, over their credit limit of ${roundMoney(customer.creditLimit).toFixed(2)}.`
            );
          }
        }
        await tx.customer.update({
          where: { id: job.customerId },
          data: { balance: { increment: credit } },
        });
      }

      if (amountNow > 0 || refund > 0) {
        await tx.repairPayment.create({
          data: {
            jobId: job.id,
            kind: refund > 0 ? "REFUND" : "PAYMENT",
            amount: refund > 0 ? refund : amountNow,
            method,
            userId: session.tenantId,
            cashierId: session.id,
          },
        });
      }

      const collectedAt = new Date();
      // Guarded on the status so a double click cannot collect twice.
      const { count } = await tx.repairJob.updateMany({
        where: { id: job.id, status: job.status },
        data: {
          status: "COLLECTED",
          collectedAt,
          finalCost: totals.total,
          creditAmount: credit,
          dueDate: credit > 0 ? dueDate ?? defaultDueDate(collectedAt) : null,
          passcode: null,
        },
      });
      if (count === 0) throw new RepairError("This job was changed by someone else. Reload and try again.");
      await tx.repairStatusEvent.create({
        data: {
          jobId: job.id,
          status: "COLLECTED",
          note: credit > 0 ? `${credit.toFixed(2)} left on account` : null,
          byId: session.id,
        },
      });
      return { credit, refund, customerId: job.customerId };
    });
    revalidateJob(jobId, outcome.customerId);
    return { success: true, credit: outcome.credit, refund: outcome.refund };
  } catch (error) {
    return fail(error, "Failed to collect the repair.");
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
    const job = await withTicketRetry(() =>
      prisma.$transaction(async (tx) => {
        const original = await findJob(tx, originalId, session.tenantId);
        if (original.status !== "COLLECTED") {
          throw new RepairError("Only a collected repair can come back under warranty.");
        }
        if (!warrantyStatus(original).active) {
          throw new RepairError("The warranty on this repair has expired.");
        }
        return tx.repairJob.create({
          data: {
            ticketNumber: await nextTicketNumber(tx, session.tenantId),
            status: "RECEIVED",
            customerId: original.customerId,
            customerName: original.customerName,
            customerPhone: original.customerPhone,
            deviceModel: original.deviceModel,
            imei: original.imei,
            reportedProblem,
            warrantyOfId: original.id,
            userId: session.tenantId,
            events: {
              create: { status: "RECEIVED", note: "Warranty return", byId: session.id },
            },
          },
          select: { id: true },
        });
      })
    );
    revalidateJob(originalId);
    return { success: true, jobId: job.id };
  } catch (error) {
    return fail(error, "Failed to open the warranty job.");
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
    await prisma.$transaction(async (tx) => {
      const job = await tx.repairJob.findFirst({
        where: { id: jobId, userId: session.tenantId },
        include: { payments: { select: { id: true } }, parts: true },
      });
      if (!job) throw new RepairError("Repair job not found or access denied.");
      if (job.status === "COLLECTED" || job.payments.length > 0) {
        throw new RepairError("This job has payments or was collected. Cancel it instead.");
      }
      for (const part of job.parts) {
        if (part.productId) {
          await tx.product.update({
            where: { id: part.productId },
            data: { stock: { increment: part.quantity } },
          });
        }
      }
      await tx.repairJob.delete({ where: { id: job.id } });
    });
    revalidatePath("/repairs");
    revalidatePath("/inventory");
    return { success: true };
  } catch (error) {
    return fail(error, "Failed to delete the repair job.");
  }
}
