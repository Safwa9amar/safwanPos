"use client";

import { Card, CardContent } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The Bundles tab's three small figures (attach rate, active packs, AOV uplift). */
export function MiniStats({ stats }: { stats: { key: string; value: string }[] }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div className="grid grid-cols-3 gap-3">
      {stats.map((s) => (
        <Card key={s.key}>
          <CardContent className="space-y-1 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {tx(`dashboard.ministat.${s.key}`)}
            </p>
            <p className="text-lg font-extrabold" dir="auto">
              {s.value}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
