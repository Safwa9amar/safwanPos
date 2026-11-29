"use client";

import Link from "next/link";
import { PackageCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { useOrdersCount } from "./use-orders-count";

/**
 * Header shortcut to the online orders with a live "waiting for you" badge.
 * Always mounted (the header is), so it is also what rings on a new order.
 */
export function OrdersHeaderLink() {
  const { t } = useTranslation();
  const counts = useOrdersCount({ ring: true });
  const pending = counts?.pending ?? 0;

  return (
    <Button asChild variant="ghost" size="icon" className="relative" aria-label={t("orders.title")}>
      <Link href="/orders">
        <PackageCheck className={cn("h-5 w-5", pending > 0 && "text-primary")} />
        {pending > 0 && (
          <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground">
            {pending > 99 ? "99+" : pending}
          </span>
        )}
      </Link>
    </Button>
  );
}
