"use client";

import Link from "next/link";
import { ClipboardList } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { canAdjustStock } from "@/lib/offline/catalog-payloads";
import { useActor } from "@/hooks/use-permission";

/** Header button of the products page: same people who may adjust stock may count it. */
export function CountStockButton() {
  const { t } = useTranslation();
  const actor = useActor();
  if (!canAdjustStock(actor)) return null;
  return (
    <Button asChild variant="outline" className="justify-center">
      <Link href="/inventory/count">
        <ClipboardList className="me-2 h-4 w-4" />
        {t("stockCount.open")}
      </Link>
    </Button>
  );
}
