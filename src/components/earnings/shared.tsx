"use client";

import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Gift, Receipt, Undo2 } from "lucide-react";

import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  earningsSearchString,
  operationTitleKey,
  operationTone,
  type ApiOperation,
  type EarningsQuery,
  type OperationType,
} from "@/lib/blink/types/money";
import { toLocaleTag } from "@/lib/money";
import { cn } from "@/lib/utils";

import { ToneChip } from "@/components/blink-cash/shared";

const TYPE_ICON: Record<OperationType, typeof Receipt> = {
  sale: Receipt,
  bonus: Gift,
  dues: ArrowUpRight,
  refund: Undo2,
};

export function OperationIcon({ type, className }: { type: OperationType; className?: string }) {
  const Icon = TYPE_ICON[type] ?? ArrowDownLeft;
  return <Icon className={className} aria-hidden />;
}

export function useOperationTitle() {
  const { t } = useTranslation();
  return (op: Pick<ApiOperation, "type" | "reference">) => {
    const { key, params } = operationTitleKey(op);
    return String(t(key as never, params as never));
  };
}

/** "Today · 14:20", "Yesterday · 18:05", "24 Oct · 09:12" (year when not current). */
export function useOperationDate() {
  const { t, language } = useTranslation();
  return (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const tag = toLocaleTag(language);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
    const time = d.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", hour12: false });
    const day = same(d, now)
      ? t("money.earn_dates_today")
      : same(d, yesterday)
        ? t("money.earn_dates_yesterday")
        : d.toLocaleDateString(tag, {
            day: "numeric",
            month: "short",
            ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
          });
    return `${day} · ${time}`;
  };
}

export function OperationRow({ op, query }: { op: ApiOperation; query: EarningsQuery }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const title = useOperationTitle();
  const date = useOperationDate();
  const debit = op.amount < 0;

  return (
    <Link
      href={`/earnings/operations/${op.id}${earningsSearchString(query)}`}
      className="flex items-center gap-3 rounded-xl p-3 transition-colors hover:bg-muted/60"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <OperationIcon type={op.type} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title(op)}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {date(op.created_at)}
          {op.store_name ? ` · ${op.store_name}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 whitespace-nowrap">
        <span className={cn("text-sm font-bold tabular-nums", debit ? "text-destructive" : "text-success")}>
          {debit ? "−" : "+"}
          {formatCurrency(Math.abs(op.amount))}
        </span>
        <ToneChip tone={operationTone(op.status)}>{t(`money.earn_status_${op.status}` as never)}</ToneChip>
      </span>
    </Link>
  );
}
