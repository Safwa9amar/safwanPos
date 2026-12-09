"use client";

import Link from "next/link";
import { ArrowUpRight, Calendar, Store } from "lucide-react";

import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useRouteId } from "@/hooks/use-route-id";
import { useDues } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import {
  duesStatusTone,
  duesPaymentRef,
  isAwaitingConfirmation,
  isGatewayMethodId,
  pendingOnlinePaymentHref,
  rejectedReasonKey,
} from "@/lib/blink/types/money";
import { findDuesTx } from "@/lib/offline/services";

import { InfoRow, PageHeader, ToneChip, useDateFormat, useMethodLabel } from "./shared";

/** A dues payment, read from the saved Blink Cash list on this PC (there is no per-payment endpoint). The id comes from the URL. */
export function DuesDetailClient() {
  const id = useRouteId("/blink-cash/dues");
  const dues = useDues();
  const tx = findDuesTx(dues.data, id);
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const date = useDateFormat();
  const methodLabel = useMethodLabel();

  if (!id || dues.loading) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <ServicesLoading />
      </div>
    );
  }

  if (!tx) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("money.detail_title")} backHref="/blink-cash/transactions" backLabel={t("money.detail_back")} />
        <p className="empty-text py-10 text-center text-sm text-muted-foreground">{t(dues.fromCache || dues.notSaved ? "services.dues.notInSaved" : "money.detail_not_found")}</p>
      </div>
    );
  }

  const onlineHref = pendingOnlinePaymentHref(tx);
  const onlineWaiting = tx.status === "pending" && isGatewayMethodId(tx.method);
  const reasonKey = tx.rejectedReason ? rejectedReasonKey(tx.rejectedReason) : null;
  const totalLabel =
    tx.status === "completed"
      ? "money.detail_total_paid"
      : tx.status === "cancelled"
        ? "money.detail_total_cancelled"
        : tx.status === "reversed"
          ? "money.detail_total_reversed"
          : "money.detail_total_pending";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <PageHeader
        title={t("money.detail_title")}
        backHref="/blink-cash/transactions"
        backLabel={t("money.detail_back")}
      />
      <SavedDataNote savedAt={dues.savedAt} fromCache={dues.fromCache} />

      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ArrowUpRight className="h-8 w-8" aria-hidden />
        </span>
        <p className="max-w-full break-words text-3xl font-extrabold tabular-nums sm:text-4xl">-{formatCurrency(tx.amount)}</p>
        <ToneChip tone={duesStatusTone(tx.status)}>{t(`money.status_${tx.status}` as never)}</ToneChip>
        {/* A pending payment may have been confirmed or rejected since this copy was saved. */}
        <AsOfNote savedAt={dues.savedAt} fromCache={dues.fromCache} kind="status" className="max-w-md text-start" />
        {onlineWaiting ? (
          <>
            <p className="max-w-md text-sm text-muted-foreground">{t("money.awaiting_online_note")}</p>
            {onlineHref && (
              <Button asChild size="sm" className="rounded-full">
                <Link href={onlineHref}>{t("money.detail_open_payment")}</Link>
              </Button>
            )}
          </>
        ) : (
          isAwaitingConfirmation(tx.status) && <p className="max-w-md text-sm text-muted-foreground">{t("money.awaiting_note")}</p>
        )}
        {tx.status === "cancelled" && tx.rejectedReason && (
          <p className="max-w-md text-sm text-destructive">
            {/* Codes the server writes itself are translated; anything else is the free text Blink finance typed. */}
            {t("money.rejected_reason", { reason: reasonKey ? t(reasonKey as never) : tx.rejectedReason })}
          </p>
        )}
      </div>

      <Card className="space-y-1 p-5">
        <div className="flex items-center gap-3 py-1.5">
          <Calendar className="h-4 w-4 text-primary" aria-hidden />
          <div className="min-w-0">
            <p className="text-xs font-bold text-muted-foreground">{t("money.detail_date")}</p>
            <p className="text-sm font-medium">{date(tx.createdAt)}</p>
          </div>
        </div>
        {tx.storeName && (
          <div className="flex items-center gap-3 py-1.5">
            <Store className="h-4 w-4 text-primary" aria-hidden />
            <div className="min-w-0">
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
        <InfoRow label={t(totalLabel as never)} strong>
          {formatCurrency(tx.total)}
        </InfoRow>
      </Card>

      <Button asChild variant="outline" className="w-full rounded-full">
        <Link href="/blink-cash/transactions">{t("money.detail_back")}</Link>
      </Button>
    </div>
  );
}
