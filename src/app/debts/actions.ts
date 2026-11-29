"use server";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { requireSession } from "@/lib/blink/session";
import type { DebtsDto } from "@/lib/blink/types/customers";
import { roundMoney } from "@/lib/money";
import type { AgingBucket } from "@/lib/debt-aging";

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
 * blink-server (`GET /pos/customers/debts`) does the aging from its own clock,
 * so it is computed once rather than per browser. Dates stay ISO strings.
 */
export async function getDebtsOverview(): Promise<
  { overview: DebtsOverview } | { error: string }
> {
  try {
    await requireSession();
    const d = await blinkFetch<DebtsDto>("/pos/customers/debts");
    return {
      overview: {
        receivable: roundMoney(d.receivable),
        overdue: roundMoney(d.overdue),
        payable: roundMoney(d.payable),
        buckets: d.buckets,
        customers: d.customers.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          balance: c.balance,
          creditLimit: c.credit_limit,
          overdueAmount: c.overdue_amount,
          oldestAgeDays: c.oldest_age_days,
          nextDueDate: c.next_due_date,
          lastPaymentDate: c.last_payment_date,
          lastRemindedAt: c.last_reminded_at,
        })),
        suppliers: d.suppliers.map((s) => ({
          id: s.id,
          name: s.name,
          phone: s.phone,
          balance: s.balance,
          lastPaymentDate: s.last_payment_date,
        })),
        shopName: d.shop_name,
      },
    };
  } catch (error) {
    if ((error as { name?: string })?.name === "AuthError") return { error: "User not authenticated" };
    if (!(error instanceof BlinkApiError)) throw error;
    console.error("Failed to load debts overview:", error);
    return { error: "Failed to load debts." };
  }
}
