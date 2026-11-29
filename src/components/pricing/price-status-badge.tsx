"use client";

import { CheckCircle2, Clock, Tag, XCircle } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { priceStatusOf, type PriceStatus, type SuggestionStatus } from "@/lib/blink/types/pricing";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const LOOK: Record<PriceStatus, { key: string; icon: typeof Tag; className: string }> = {
  suggested: { key: "pricing.suggested", icon: CheckCircle2, className: "bg-success/10 text-success" },
  pending: { key: "pricing.pending_review", icon: Clock, className: "bg-warning/15 text-warning" },
  rejected: { key: "pricing.rejected", icon: XCircle, className: "bg-destructive/10 text-destructive" },
  not_suggested: { key: "pricing.suggest", icon: Tag, className: "bg-primary/10 text-primary" },
};

/** The list's right-hand badge: Suggested / In review / Rejected, or a "Suggest" call to action. */
export function PriceStatusBadge({ status }: { status: SuggestionStatus | null }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const look = LOOK[priceStatusOf(status)];
  const Icon = look.icon;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", look.className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {tx(look.key)}
    </span>
  );
}
