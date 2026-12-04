"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { formatMoney } from "@/lib/money";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Delivery fee, minimum order and estimate. Read-only: Blink alone sets these. */
export function DeliveryTab({ store }: { store: ApiMerchantStore }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;

  const fee = Number(store.delivery_fee) || 0;
  const minOrder = Number(store.min_order) || 0;
  const time = store.delivery_time?.trim() || "—";

  const rows: Array<[string, string]> = [
    [tx("store.delivery_fee"), formatMoney(fee, language, 0)],
    [tx("store.min_order"), minOrder > 0 ? formatMoney(minOrder, language, 0) : tx("store.min_order_none")],
    [tx("store.delivery_time"), time],
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{tx("store.delivery")}</CardTitle>
      </CardHeader>
      <CardContent className="grid max-w-xl gap-4">
        <dl className="grid gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 border-b pb-2 last:border-b-0">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">{tx("store.delivery_readonly_note")}</p>
      </CardContent>
    </Card>
  );
}
