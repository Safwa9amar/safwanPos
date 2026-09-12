
"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";

/** `userId` is resolved from the session, never accepted from the browser. */
const RepairJobSchema = z.object({
  id: z.string().optional(),
  customerName: z.string().min(1, "Customer name is required"),
  customerPhone: z.string().min(1, "Customer phone is required"),
  deviceModel: z.string().min(1, "Device model is required"),
  imei: z.string().optional(),
  reportedProblem: z.string().min(1, "Reported problem is required"),
  notes: z.string().optional(),
  status: z.string().min(1, "Status is required"),
  estimatedCost: z.coerce.number().optional(),
  finalCost: z.coerce.number().optional(),
  boxNumber: z.coerce.number().optional(),
});

export async function getRepairJobs() {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };

  try {
    const jobs = await prisma.repairJob.findMany({
      where: { userId: session.tenantId },
      orderBy: { createdAt: "desc" },
    });
    return { jobs };
  } catch (error) {
    console.error(error);
    return { error: "Failed to fetch repair jobs" };
  }
}

export async function upsertRepairJob(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  const tenantId = session.tenantId;

  // Empty numeric inputs arrive as "" and must be dropped rather than coerced
  // to 0. Build a plain object so the optional keys can actually be removed —
  // `Object.fromEntries` is typed as holding `FormDataEntryValue`, not
  // `undefined`.
  const values: Record<string, FormDataEntryValue | undefined> =
    Object.fromEntries(formData.entries());

  for (const key of ["estimatedCost", "finalCost", "boxNumber"] as const) {
    if (values[key] === "") delete values[key];
  }

  const validatedFields = RepairJobSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  const { id, ...data } = validatedFields.data;

  try {
    if (id) {
        const existingJob = await prisma.repairJob.findFirst({
          where: { id, userId: tenantId },
          select: { id: true },
        });
        if (!existingJob) return { error: "Repair job not found or access denied." };
    }
    const job = await prisma.repairJob.upsert({
      where: { id: id || "" },
      update: data,
      create: { ...data, userId: tenantId },
    });
    revalidatePath("/repairs");
    return { success: true, job };
  } catch (error) {
    console.error(error);
    return { error: "Failed to save repair job." };
  }
}

export async function deleteRepairJob(jobId: string) {
    const session = await getSession();
    if (!session) return { error: "You are not signed in." };

    try {
        const existingJob = await prisma.repairJob.findFirst({
          where: { id: jobId, userId: session.tenantId },
          select: { id: true },
        });
        if (!existingJob) return { error: "Repair job not found or access denied." };

        await prisma.repairJob.delete({ where: { id: existingJob.id }});
        revalidatePath('/repairs');
        return { success: true };
    } catch (error) {
        console.error(error);
        return { error: "Failed to delete repair job." };
    }
}
