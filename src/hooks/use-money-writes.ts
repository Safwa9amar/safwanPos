"use client";

import { trackFeature, type UsageFeature } from "@/lib/usage";
import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import * as customer from "@/lib/offline/customer-writes";
import * as finance from "@/lib/offline/finance-writes";
import { keepMine } from "@/lib/offline/keep-mine";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import type { Translate, WriteCtx } from "@/lib/offline/write-ctx";
import { useActor } from "@/hooks/use-permission";

type Values = Record<string, unknown>;

/**
 * The write functions of the daily-money screens, same names and result shapes as the old server
 * actions. Each saves locally, queues the operation, and asks the sync engine to send it now.
 */
export function useMoneyWrites() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const { t } = useTranslation();
  const staffId = user?.staff?.id ?? null;
  const userName = user?.name ?? "";
  const role = useActor();

  return useMemo(() => {
    const notReady = { error: t("pos.tillNotReady"), message: t("pos.tillNotReady") };
    const run =
      <A extends unknown[], R>(fn: (ctx: WriteCtx, ...args: A) => Promise<R>, key?: (...args: A) => UsageFeature | null) =>
      async (...args: A): Promise<R> => {
        if (!db) return notReady as unknown as R;
        try {
          const out = await fn({ db, staffId, userName, role, t: t as unknown as Translate }, ...args);
          syncNow();
          const k = key?.(...args);
          if (k && !(out as { error?: unknown; errors?: unknown } | null)?.error && !(out as { errors?: unknown } | null)?.errors) trackFeature(k);
          return out;
        } catch (e) {
          // Offline past the block limit: `enqueue` refused before anything was saved (one transaction).
          if (isOfflineBlocked(e)) {
            const blocked = t("offline.blocked.error");
            return { error: blocked, message: blocked } as unknown as R;
          }
          throw e;
        }
      };
    return {
      upsertCustomer: run(customer.upsertCustomer, (v) => (v.id ? null : "customer.create")),
      saveCustomerLegalDetails: run(customer.saveCustomerLegalDetails),
      deleteCustomer: run(customer.deleteCustomer),
      addPayment: run(customer.addPayment, () => "customer.payment"),
      writeOffDebt: run(customer.writeOffDebt),
      voidPayment: run(customer.voidPayment),
      markCustomerReminded: run(customer.markCustomerReminded),
      keepMine: run(keepMine),
      upsertExpense: run((ctx, values: Values) => finance.upsertEntry(ctx, "expense", values), (v) => (v.id ? null : "expense.add")),
      deleteExpense: run((ctx, id: string) => finance.deleteEntry(ctx, "expense", id)),
      upsertExpenseCategory: run((ctx, values: Values) => finance.upsertCategory(ctx, "expense", values)),
      deleteExpenseCategory: run((ctx, id: string) => finance.deleteCategory(ctx, "expense", id)),
      upsertIncomeEntry: run((ctx, values: Values) => finance.upsertEntry(ctx, "income", values)),
      deleteIncomeEntry: run((ctx, id: string) => finance.deleteEntry(ctx, "income", id)),
      upsertIncomeCategory: run((ctx, values: Values) => finance.upsertCategory(ctx, "income", values)),
      deleteIncomeCategory: run((ctx, id: string) => finance.deleteCategory(ctx, "income", id)),
    };
  }, [db, syncNow, staffId, userName, role, t]);
}
