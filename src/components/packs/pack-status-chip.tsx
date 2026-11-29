"use client";

import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/hooks/use-translation";
import { isPackRejected, type Pack } from "@/lib/blink/types/packs";
import { cn } from "@/lib/utils";

/** Active / under review / inactive / archived, or "Not approved" when Blink turned it off. */
export function PackStatusChip({ pack }: { pack: Pick<Pack, "status" | "reviewNote"> }) {
  const { t } = useTranslation();
  const rejected = isPackRejected(pack);
  const style = rejected
    ? "bg-destructive/15 text-destructive"
    : pack.status === "active"
      ? "bg-success/15 text-success"
      : pack.status === "under_review"
        ? "bg-warning/20 text-warning-foreground dark:text-warning"
        : "bg-muted text-muted-foreground";
  const label = rejected
    ? t("packs.status_rejected")
    : t(
        (pack.status === "under_review"
          ? "packs.status_review"
          : `packs.status_${pack.status}`) as never
      );
  return <Badge className={cn("whitespace-nowrap border-transparent", style)}>{label}</Badge>;
}
