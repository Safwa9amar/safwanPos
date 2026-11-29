"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";
import {
  AGING_BUCKETS,
  ageCustomerDebt,
  emptyBuckets,
  type AgingBucket,
} from "@/lib/debt-aging";
import { repairCreditAsCharge } from "@/lib/repairs";

export interface CustomerDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  creditLimit: number | null;
  overdueAmount: number;
  oldestAgeDays: number;
  nextDueDate: string | null;
  lastPaymentDate: string | null;
  lastRemindedAt: string | null;
}

export interface SupplierDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  lastPaymentDate: string | null;
}

export interface DebtsOverview {
  receivable: number;
  overdue: number;
  payable: number;
  buckets: Record<AgingBucket, number>;
  customers: CustomerDebtRow[];
  suppliers: SupplierDebtRow[];
  shopName: string | null;
}

/**
 * Everything the debts page needs: who owes the shop, how long they have owed
 * it, and what the shop owes its suppliers.
 *
 * Dates are returned as ISO strings so the aging is computed once, here, from
 * the server clock rather than per browser.
 */
export async function getDebtsOverview(): Promise<
  { overview: DebtsOverview } | { error: string }
> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  const tenantId = session.tenantId;

  try {
    const [customers, suppliers, profile] = await Promise.all([
      prisma.customer.findMany({
        where: { userId: tenantId, balance: { gt: 0 } },
        select: {
          id: true,
          name: true,
          phone: true,
          balance: true,
          creditLimit: true,
          createdAt: true,
          lastRemindedAt: true,
          sales: {
            where: { paymentType: "CREDIT" },
            select: {
              id: true,
              saleDate: true,
              dueDate: true,
              totalAmount: true,
              discount: true,
              amountPaid: true,
            },
          },
          // Repairs collected with part of the bill left on account.
          repairJobs: {
            where: { creditAmount: { gt: 0 } },
            select: { id: true, collectedAt: true, dueDate: true, creditAmount: true, updatedAt: true },
          },
          payments: {
            where: { voidedAt: null, kind: "PAYMENT" },
            select: { paymentDate: true },
            orderBy: { paymentDate: "desc" },
            take: 1,
          },
        },
      }),
      prisma.supplier.findMany({
        where: { userId: tenantId, balance: { gt: 0 } },
        select: {
          id: true,
          name: true,
          phone: true,
          balance: true,
          payments: {
            select: { paymentDate: true },
            orderBy: { paymentDate: "desc" },
            take: 1,
          },
        },
        orderBy: { balance: "desc" },
      }),
      prisma.companyProfile.findUnique({
        where: { userId: tenantId },
        select: { name: true },
      }),
    ]);

    const now = new Date();
    const buckets = emptyBuckets();

    const customerRows: CustomerDebtRow[] = customers
      // Float residue can leave a "paid" customer at 0.0000001.
      .filter((c) => roundMoney(c.balance) > 0)
      .map((c) => {
        const charges = [
          ...c.sales,
          ...c.repairJobs.map(repairCreditAsCharge).filter((r) => r !== null),
        ];
        const aging = ageCustomerDebt(c.balance, charges, c.createdAt, now);
        for (const bucket of AGING_BUCKETS) {
          buckets[bucket] = roundMoney(buckets[bucket] + aging.buckets[bucket]);
        }
        return {
          id: c.id,
          name: c.name,
          phone: c.phone,
          balance: aging.outstanding,
          creditLimit: c.creditLimit,
          overdueAmount: aging.overdueAmount,
          oldestAgeDays: aging.oldestAgeDays,
          nextDueDate: aging.nextDueDate?.toISOString() ?? null,
          lastPaymentDate: c.payments[0]?.paymentDate.toISOString() ?? null,
          lastRemindedAt: c.lastRemindedAt?.toISOString() ?? null,
        };
      })
      // Most urgent first: overdue money, then the largest balances.
      .sort((a, b) => b.overdueAmount - a.overdueAmount || b.balance - a.balance);

    const supplierRows: SupplierDebtRow[] = suppliers
      .filter((s) => roundMoney(s.balance) > 0)
      .map((s) => ({
        id: s.id,
        name: s.name,
        phone: s.phone,
        balance: roundMoney(s.balance),
        lastPaymentDate: s.payments[0]?.paymentDate.toISOString() ?? null,
      }));

    return {
      overview: {
        receivable: sumMoney(customerRows.map((c) => c.balance)),
        overdue: sumMoney(customerRows.map((c) => c.overdueAmount)),
        payable: sumMoney(supplierRows.map((s) => s.balance)),
        buckets,
        customers: customerRows,
        suppliers: supplierRows,
        shopName: profile?.name ?? null,
      },
    };
  } catch (error) {
    console.error("Failed to load debts overview:", error);
    return { error: "Failed to load debts." };
  }
}
