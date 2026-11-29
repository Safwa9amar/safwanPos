"use client";

import { useState } from "react";
import { CheckCircle2, ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/context/auth-context";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import { badgeLabel } from "@/lib/store-notifications";
import { groupBySeverity } from "@/lib/store-required-actions";
import { RequiredActionGroups } from "./required-action-card";
import { useRequiredActions } from "./use-polled";

/**
 * Header button with the count of things Blink needs from the merchant (red when something blocks
 * selling) and a sheet with the list, each item linking to the POS screen that fixes it.
 * Owner / manager only — staff cashiers never see it.
 */
export function RequiredActionsIndicator() {
  const { user } = useAuth();
  const role = user?.posRole;
  if (role !== "owner" && role !== "manager") return null;
  return <Indicator />;
}

function Indicator() {
  const { t } = useTranslation();
  const tx = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  const { dir } = useLanguage();
  const [open, setOpen] = useState(false);
  const { data, loaded } = useRequiredActions();

  const total = data?.total ?? 0;
  const blocking = data?.blocking ?? 0;
  const groups = groupBySeverity(data?.actions ?? []);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative"
        onClick={() => setOpen(true)}
        aria-label={`${tx("store.ra.indicator")}${total ? ` (${total})` : ""}`}
      >
        <ListChecks className={cn("h-5 w-5", blocking > 0 && "text-destructive")} />
        {total > 0 && (
          <span
            className={cn(
              "absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none",
              blocking > 0 ? "bg-destructive text-destructive-foreground" : "bg-warning text-warning-foreground"
            )}
          >
            {badgeLabel(total)}
          </span>
        )}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={dir === "rtl" ? "left" : "right"} className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="text-start">
            <SheetTitle>{tx("store.ra.panel_title")}</SheetTitle>
            <SheetDescription>
              {total > 0
                ? blocking > 0
                  ? tx("store.ra.summary_blocking", { count: blocking })
                  : tx("store.ra.summary_ok")
                : tx("store.ra.panel_sub")}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4">
            {loaded && total === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <CheckCircle2 className="h-9 w-9 text-success" aria-hidden />
                <p className="font-semibold">{tx("store.ra.all_set_title")}</p>
                <p className="text-sm text-muted-foreground">{tx("store.ra.all_set_subtitle")}</p>
              </div>
            ) : (
              <RequiredActionGroups groups={groups} onNavigate={() => setOpen(false)} />
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
