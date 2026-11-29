"use client";

import Link from "next/link";
import { ArrowUpRight, Calendar, Store } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  duesStatusTone,
  duesPaymentRef,
  isAwaitingConfirmation,
  type DuesTransaction,
} from "@/lib/blink/types/money";

import { InfoRow, PageHeader, ToneChip, useDateFormat, useMethodLabel } from "./shared";

export function DuesDetailClient({ tx }: { tx: DuesTransaction | null }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const date = useDateFormat();
  const methodLabel = useMethodLabel();

  if (!tx) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("money.detail_title")} backHref="/blink-cash/transactions" backLabel={t("money.detail_back")} />
        <p className="py-10 text-center text-sm text-muted-foreground">{t("money.detail_not_found")}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <PageHeader
        title={t("money.detail_title")}
        backHref="/blink-cash/transactions"
        backLabel={t("money.detail_back")}
      />

      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ArrowUpRight className="h-8 w-8" aria-hidden />
        </span>
        <p className="text-4xl font-extrabold tabular-nums">-{formatCurrency(tx.amount)}</p>
        <ToneChip tone={duesStatusTone(tx.status)}>{t(`money.status_${tx.status}` as never)}</ToneChip>
        {isAwaitingConfirmation(tx.status) && (
          <p className="max-w-md text-sm text-muted-foreground">{t("money.awaiting_note")}</p>
        )}
        {tx.status === "cancelled" && tx.rejectedReason && (
          <p className="max-w-md text-sm text-destructive">
            {t("money.rejected_reason", { reason: tx.rejectedReason })}
          </p>
        )}
      </div>

      <Card className="space-y-1 p-5">
        <div className="flex items-center gap-3 py-1.5">
          <Calendar className="h-4 w-4 text-primary" aria-hidden />
          <div>
            <p className="text-xs font-bold text-muted-foreground">{t("money.detail_date")}</p>
            <p className="text-sm font-medium">{date(tx.createdAt)}</p>
          </div>
        </div>
        {tx.storeName && (
          <div className="flex items-center gap-3 py-1.5">
            <Store className="h-4 w-4 text-primary" aria-hidden />
            <div>
              <p className="text-xs font-bold text-muted-foreground">{t("money.detail_store")}</p>
              <p className="text-sm font-medium">{tx.storeName}</p>
            </div>
          </div>
        )}
        <InfoRow label={t("money.summary_method")}>{methodLabel(tx.method)}</InfoRow>
        <InfoRow label={t("money.summary_transaction_id")}>{duesPaymentRef(tx.id)}</InfoRow>
      </Card>

      <Card className="space-y-1 p-5">
        <h2 className="pb-1 font-bold">{t("money.detail_breakdown")}</h2>
        <InfoRow label={t("money.detail_payment_amount")}>{formatCurrency(tx.amount)}</InfoRow>
        <InfoRow label={t("money.detail_fees")}>{formatCurrency(tx.fees)}</InfoRow>
        <div className="my-1 border-t" />
        <InfoRow label={t("money.detail_total_paid")} strong>
          {formatCurrency(tx.total)}
        </InfoRow>
      </Card>

      <Button asChild variant="outline" className="w-full rounded-full">
        <Link href="/blink-cash/transactions">{t("money.detail_back")}</Link>
      </Button>
    </div>
  );
}
