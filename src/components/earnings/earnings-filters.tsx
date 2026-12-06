"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarRange, Store } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/hooks/use-translation";
import {
  EARNINGS_PERIODS,
  earningsSearchString,
  type EarningsPeriod,
  type EarningsQuery,
} from "@/lib/blink/types/money";

const today = () => new Date().toISOString().slice(0, 10);

/** Period + custom range + store scope. State lives in the URL so every page shares it. */
export function EarningsFilters({
  query,
  stores,
}: {
  query: EarningsQuery;
  stores: { id: string; name: string }[];
}) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const [from, setFrom] = useState(query.from ?? today());
  const [to, setTo] = useState(query.to ?? today());

  // The filter is the URL's query, read on the client. Changing it rewrites the URL in place (no page request), so it also works
  // with no internet: the page reads the new period from its saved copy, or says it is not saved on this PC yet.
  const go = (next: EarningsQuery) => window.history.replaceState(null, "", `${pathname}${earningsSearchString(next)}`);

  const onPeriod = (p: EarningsPeriod) => {
    if (p === "custom") go({ ...query, period: "custom", from, to });
    else go({ period: p, scope: query.scope });
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarRange className="h-3.5 w-3.5" aria-hidden />
          {t("money.earn_choose_period")}
        </Label>
        <Select value={query.period} onValueChange={(v) => onPeriod(v as EarningsPeriod)}>
          <SelectTrigger className="w-48 rounded-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EARNINGS_PERIODS.map((p) => (
              <SelectItem key={p} value={p}>
                {t(`money.earn_period_${p}` as never)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {stores.length > 1 && (
        <div className="space-y-1">
          <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Store className="h-3.5 w-3.5" aria-hidden />
            {t("money.earn_choose_scope")}
          </Label>
          <Select value={query.scope} onValueChange={(v) => go({ ...query, scope: v })}>
            <SelectTrigger className="w-56 rounded-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("money.earn_all_stores")}</SelectItem>
              {stores.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {query.period === "custom" && (
        <>
          <div className="space-y-1">
            <Label htmlFor="earn-from" className="text-xs text-muted-foreground">
              {t("money.earn_custom_from")}
            </Label>
            <Input
              id="earn-from"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="earn-to" className="text-xs text-muted-foreground">
              {t("money.earn_custom_to")}
            </Label>
            <Input
              id="earn-to"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className="w-40"
            />
          </div>
          <Button
            type="button"
            className="rounded-full"
            disabled={!from || !to}
            onClick={() => go({ ...query, period: "custom", from, to })}
          >
            {t("money.earn_apply")}
          </Button>
        </>
      )}
    </div>
  );
}
