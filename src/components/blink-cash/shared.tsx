"use client";

import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import type { StatusTone } from "@/lib/blink/types/money";
import { cn } from "@/lib/utils";

const TONE: Record<StatusTone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/20 text-warning-foreground dark:text-warning",
  destructive: "bg-destructive/15 text-destructive",
};

export function ToneChip({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <Badge className={cn("whitespace-nowrap border-transparent", TONE[tone])}>{children}</Badge>
  );
}

export const TONE_ICON_BG: Record<StatusTone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/20 text-warning-foreground dark:text-warning",
  destructive: "bg-destructive/15 text-destructive",
};

/** "May 27, 2026 • 10:14" in the app language. */
export function useDateFormat() {
  const { language } = useTranslation();
  return (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const tag = toLocaleTag(language);
    return (
      d.toLocaleDateString(tag, { month: "short", day: "numeric", year: "numeric" }) +
      " • " +
      d.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit" })
    );
  };
}

/** Page frame: back link, title, optional action. */
export function PageHeader({
  title,
  subtitle,
  backHref,
  backLabel,
  action,
}: {
  title: string;
  subtitle?: string;
  backHref?: string;
  backLabel?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        {backHref && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
            {backLabel}
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function LoadError({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center">
      <p className="text-sm text-destructive">{message}</p>
      <Button variant="outline" onClick={onRetry}>
        <RefreshCw className="me-2 h-4 w-4" aria-hidden />
        {retryLabel}
      </Button>
    </div>
  );
}

/** One label / value line of a card. */
export function InfoRow({
  label,
  children,
  strong,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span className={cn("text-muted-foreground", strong && "font-semibold text-foreground")}>
        {label}
      </span>
      <span className={cn("min-w-0 break-words text-end font-medium tabular-nums", strong && "text-base font-bold")}>
        {children}
      </span>
    </div>
  );
}

const KNOWN_METHODS = new Set(["edahabia", "cib", "card", "cash_office", "ccp", "baridimob"]);

/** Display label of a payment method id (known ids translated, others shown as sent). */
export function useMethodLabel() {
  const { t } = useTranslation();
  return (id: string, fallback?: string) =>
    KNOWN_METHODS.has(id) ? String(t(`money.method_${id}` as never)) : (fallback ?? id);
}
