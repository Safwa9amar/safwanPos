"use client";

import Link from "next/link";
import { Calendar, LayoutGrid, Store } from "lucide-react";

import { PageHeader, ToneChip } from "@/components/blink-cash/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  earningsSearchString,
  operationTone,
  type ApiOperation,
  type EarningsQuery,
} from "@/lib/blink/types/money";
import { cn } from "@/lib/utils";

import { OperationIcon, useOperationDate, useOperationTitle } from "./shared";

/**
 * Operation detail. The earnings response carries only the entry itself (no
 * fee split), so this shows the amount as the server reports it — the app's
 * 4 % "platform fees" line is a client-side estimate and is not reproduced.
 */
export function OperationDetailClient({
  op,
  query,
}: {
  op: ApiOperation | null;
  query: EarningsQuery;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const title = useOperationTitle();
  const date = useOperationDate();
  const back = `/earnings/operations${earningsSearchString(query)}`;

  if (!op) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("money.earn_op_title")} backHref={back} backLabel={t("money.earn_ops_title")} />
        <p className="py-10 text-center text-sm text-muted-foreground">{t("money.earn_op_not_found")}</p>
      </div>
    );
  }

  const debit = op.amount < 0;
  const gross = Math.abs(op.amount);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("money.earn_op_title")} backHref={back} backLabel={t("money.earn_ops_title")} />

      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
          <OperationIcon type={op.type} className="h-8 w-8" />
        </span>
        <p className={cn("text-4xl font-extrabold tabular-nums", debit ? "text-destructive" : "text-success")}>
          {debit ? "−" : "+"}
          {formatCurrency(gross)}
        </p>
        <p className="font-medium">{title(op)}</p>
        <ToneChip tone={operationTone(op.status)}>{t(`money.earn_status_${op.status}` as never)}</ToneChip>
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
        <p className="font-mono text-sm">{op.reference ?? `#${op.id.slice(0, 8).toUpperCase()}`}</p>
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
      <span className="text-primary">{icon}</span>
      <div>
        <p className="text-xs font-bold text-muted-foreground">{label}</p>
        <p className="text-sm font-medium">{children}</p>
      </div>
    </div>
  );
}
