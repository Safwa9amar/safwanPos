"use client";

import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/hooks/use-translation";
import type { OrderStage } from "@/lib/orders";
import { cn } from "@/lib/utils";

const STYLES: Record<OrderStage, string> = {
  pending: "border-transparent bg-warning/20 text-warning-foreground dark:text-warning",
  accepted: "border-transparent bg-accent text-primary",
  ready: "border-transparent bg-success/15 text-success",
  in_delivery: "border-transparent bg-accent text-primary",
  delivered: "border-transparent bg-success text-success-foreground",
  rejected: "border-transparent bg-destructive/15 text-destructive",
  canceled: "border-transparent bg-muted text-muted-foreground",
};

export function OrderStatusChip({ stage }: { stage: OrderStage }) {
  const { t } = useTranslation();
  return <Badge className={cn("whitespace-nowrap", STYLES[stage])}>{t(`orders.stage.${stage}` as never)}</Badge>;
}
