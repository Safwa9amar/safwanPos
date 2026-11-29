"use client";

import { CheckCircle2, ListChecks } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import { groupBySeverity } from "@/lib/store-required-actions";
import { RequiredActionGroups } from "./required-action-card";
import { useRequiredActions } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The to-do list on the store page: what Blink needs, each item linking to where it is fixed. */
export function RequiredActionsPanel() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { data, loaded } = useRequiredActions();
  if (!loaded || !data) return null;

  if (data.total === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-success/40 bg-success/10 p-3">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
        <div>
          <p className="text-sm font-semibold">{tx("store.ra.all_set_title")}</p>
          <p className="text-xs text-muted-foreground">{tx("store.ra.all_set_subtitle")}</p>
        </div>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ListChecks className="h-4 w-4" aria-hidden />
          {tx("store.ra.summary_title", { count: data.total })}
        </CardTitle>
        <CardDescription>
          {data.blocking > 0 ? tx("store.ra.summary_blocking", { count: data.blocking }) : tx("store.ra.summary_ok")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <RequiredActionGroups groups={groupBySeverity(data.actions)} />
      </CardContent>
    </Card>
  );
}
