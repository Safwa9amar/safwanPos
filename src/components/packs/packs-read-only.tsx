"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { WifiOff } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";

/** The packs this till sells, from the local copy. Read only: packs are created and changed with internet. */
export function PacksReadOnly() {
  const { t } = useTranslation();
  const { db } = useSync();
  const { formatCurrency } = useCurrency();
  const packs = useLiveQuery(async () => (db ? (await db.packs.toArray()).sort((a, b) => a.name.localeCompare(b.name)) : undefined), [db]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("packs.offline.title")}</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          {t("packs.offline.subtitle")}
        </p>
      </div>
      {packs?.length === 0 && <p className="text-sm text-muted-foreground">{t("packs.offline.empty")}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {packs?.map((pack) => (
          <Card key={pack.id}>
            <CardContent className="flex flex-col gap-2 p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{pack.name}</span>
                <span className="font-semibold">{formatCurrency(pack.price)}</span>
              </div>
              {pack.savings > 0 && <p className="text-xs text-muted-foreground">{t("packs.offline.saves", { amount: formatCurrency(pack.savings) })}</p>}
              <ul className="text-sm text-muted-foreground">
                {pack.items.map((i) => (
                  <li key={i.product_id}>
                    <bdi>
                      {i.name} × {i.quantity}
                      {i.free_qty > 0 ? ` (+${i.free_qty})` : ""}
                    </bdi>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("packs.offline.sellable", { count: pack.max_sellable })}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
