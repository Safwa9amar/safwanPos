"use client";

import Link from "next/link";
import { Calendar, LayoutGrid, Store } from "lucide-react";

import { PageHeader, ToneChip } from "@/components/blink-cash/shared";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useRouteId } from "@/hooks/use-route-id";
import { useEarnings, useEarningsQuery } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { earningsSearchString, operationTone } from "@/lib/blink/types/money";
import { WIDEST_EARNINGS_QUERY, findOperation, isWidestEarnings } from "@/lib/offline/services";
import { cn } from "@/lib/utils";

import { OperationIcon, useOperationDate, useOperationTitle } from "./shared";

/**
 * Operation detail. The earnings response carries only the entry itself (no
 * fee split), so this shows the amount as the server reports it — the app's
 * 4 % "platform fees" line is a client-side estimate and is not reproduced.
 */
export function OperationDetailClient() {
  // The id and the list's filter come from the URL on the client. The operation is read from the saved earnings list of that
  // filter (there is no per-operation endpoint); a bookmarked link falls back to the widest saved window (this year, all stores).
  const id = useRouteId("/earnings/operations");
  const query = useEarningsQuery();
  const main = useEarnings(query);
  const inMain = findOperation(main.data, id);
  const mainSettled = !main.loading && !!id;
  const widest = !isWidestEarnings(query);
  const fallback = useEarnings(WIDEST_EARNINGS_QUERY, mainSettled && !inMain && widest);
  const op = inMain ?? findOperation(fallback.data, id);
  const source = inMain ? main : fallback;
  const waiting = !id || main.loading || (!inMain && widest && fallback.loading);
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const title = useOperationTitle();
  const date = useOperationDate();
  const back = `/earnings/operations${earningsSearchString(query)}`;

  if (waiting && !op) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <ServicesLoading />
      </div>
    );
  }

  if (!op) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("money.earn_op_title")} backHref={back} backLabel={t("money.earn_ops_title")} />
        <p className="empty-text py-10 text-center text-sm text-muted-foreground">
          {t(main.fromCache || main.notSaved || fallback.fromCache || fallback.notSaved ? "services.operation.notInSaved" : "money.earn_op_not_found")}
        </p>
      </div>
    );
  }

  const debit = op.amount < 0;
  const gross = Math.abs(op.amount);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("money.earn_op_title")} backHref={back} backLabel={t("money.earn_ops_title")} />
      <SavedDataNote savedAt={source.savedAt} fromCache={source.fromCache} />

      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <OperationIcon type={op.type} className="h-8 w-8" />
        </span>
        <p className={cn("max-w-full break-words text-3xl font-extrabold tabular-nums sm:text-4xl", debit ? "text-destructive" : "text-success")}>
          {debit ? "−" : "+"}
          {formatCurrency(gross)}
        </p>
        <p className="font-medium">{title(op)}</p>
        <ToneChip tone={operationTone(op.status)}>{t(`money.earn_status_${op.status}` as never)}</ToneChip>
        {/* A pending operation may have settled since this copy was saved. */}
        <AsOfNote savedAt={source.savedAt} fromCache={source.fromCache} kind="status" className="max-w-md text-start" />
      </div>

      <Card className="space-y-3 p-5">
        <Row icon={<Calendar className="h-4 w-4" aria-hidden />} label={t("money.earn_op_date")}>
          {date(op.created_at)}
        </Row>
        <Row icon={<LayoutGrid className="h-4 w-4" aria-hidden />} label={t("money.earn_op_type")}>
          {t(`money.earn_type_${op.type}` as never)}
        </Row>
        {op.store_name && (
          <Row icon={<Store className="h-4 w-4" aria-hidden />} label={t("money.earn_op_store")}>
            {op.store_name}
          </Row>
        )}
      </Card>

      <Card className="space-y-1 p-5">
        <h2 className="pb-1 font-bold">{t("money.earn_op_breakdown")}</h2>
        <div className="flex items-center justify-between gap-4 py-1.5">
          <span className="font-semibold">{t("money.earn_op_net_amount")}</span>
          <span className={cn("text-base font-bold tabular-nums", debit ? "text-destructive" : "text-success")}>
            {debit ? "−" : "+"}
            {formatCurrency(gross)}
          </span>
        </div>
      </Card>

      <Card className="space-y-1 p-5">
        <p className="text-xs font-bold text-muted-foreground">{t("money.earn_op_reference")}</p>
        <p className="break-all font-mono text-sm">{op.reference ?? `#${op.id.slice(0, 8).toUpperCase()}`}</p>
      </Card>

      <Button asChild variant="outline" className="w-full rounded-full">
        <Link href={back}>{t("money.earn_ops_title")}</Link>
      </Button>
    </div>
  );
}

function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 text-primary">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs font-bold text-muted-foreground">{label}</p>
        <p className="break-words text-sm font-medium">{children}</p>
      </div>
    </div>
  );
}
