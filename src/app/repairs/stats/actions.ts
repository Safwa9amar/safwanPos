"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { computeRepairStats, type RepairStats } from "@/lib/repair-stats";

const REPAIR_ROLES = ["ADMIN", "PHONE_REPAIR"];

/** The widest period the page offers, so a crafted call can't scan forever. */
const MAX_RANGE_MS = 400 * 24 * 60 * 60 * 1000;

export async function getRepairStats(range: { from: Date; to: Date }): Promise<RepairStats | { error: string }> {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!REPAIR_ROLES.includes(session.role)) return { error: "You do not have access to repairs." };

  const from = new Date(range.from);
  const to = new Date(range.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to || to.getTime() - from.getTime() > MAX_RANGE_MS) {
    return { error: "Invalid date range." };
  }

  try {
    const period = { gte: from, lte: to };
    const [jobs, payments] = await Promise.all([
      prisma.repairJob.findMany({
        where: {
          userId: session.tenantId,
          OR: [
            { createdAt: period },
            { collectedAt: period },
            { status: { notIn: ["COLLECTED", "CANCELLED"] } },
          ],
        },
        select: {
          status: true,
          deviceModel: true,
          warrantyOfId: true,
          createdAt: true,
          readyAt: true,
          collectedAt: true,
          laborCost: true,
          discount: true,
          creditAmount: true,
          parts: { select: { quantity: true, unitCost: true, unitPrice: true } },
          payments: { select: { kind: true, amount: true } },
        },
      }),
      prisma.repairPayment.findMany({
        where: { userId: session.tenantId, createdAt: period },
        select: { kind: true, amount: true, method: true, createdAt: true },
      }),
    ]);
    return computeRepairStats(jobs, payments, { from, to });
  } catch (error) {
    console.error("Failed to load repair stats:", error);
    return { error: "Failed to load repair statistics." };
  }
}
