"use client";

import { useEffect, useState } from "react";
import { Store as StoreIcon } from "lucide-react";

import { updateStore } from "@/app/store/actions";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { openSwitchPatch, scheduleOpenNow, storeOpenState, todayHoursLabel } from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { notifyStoreChanged } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * The store's on/off switch. It does what it says right now: a state the weekly hours do not give is forced
 * (manual override); a state they do give hands the store back to its schedule.
 */
export function OpenNowCard({
  store,
  onStore,
  editable,
}: {
  store: ApiMerchantStore;
  onStore: (s: ApiMerchantStore) => void;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [pending, setPending] = useState(false);
  // The schedule moves on by itself: re-evaluate every 30 s.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const state = storeOpenState(store, now);
  const hasHours = !!store.hours && Object.keys(store.hours).length > 0;

  const sub = (() => {
    if (state.forced) return state.isOpen ? tx("store.open_sub_forced_open") : tx("store.open_sub_forced_closed");
    if (!hasHours) return tx("store.open_sub_no_hours");
    if (state.isOpen) {
      const today = todayHoursLabel(store.hours, now);
      return today ? tx("store.today_hours", { hours: today }) : tx("store.open_sub_schedule");
    }
    if (state.next) {
      return state.next.today
        ? tx("store.next_open_today", { time: state.next.time })
        : tx("store.next_open_day", { day: tx(`store.days.${state.next.day}`), time: state.next.time });
    }
    return tx("store.closed_today");
  })();

  const onToggle = async (next: boolean) => {
    setPending(true);
    // Outside the schedule this forces the state (opening at night, closing during the day); inside it, the schedule takes over again.
    const res = await updateStore(openSwitchPatch(next, scheduleOpenNow(store, new Date())));
    setPending(false);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("store.save_failed"), description: res.error });
      return;
    }
    onStore(res.store);
    notifyStoreChanged();
  };

  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-4">
        <span
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
            state.isOpen ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
          )}
        >
          <StoreIcon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {tx("store.open_now")}
            <span className={cn("ms-2 text-sm font-medium", state.isOpen ? "text-success" : "text-muted-foreground")}>
              {state.isOpen ? tx("store.open") : tx("store.closed")}
            </span>
          </p>
          <p className="truncate text-sm text-muted-foreground">{sub}</p>
        </div>
        <Switch
          checked={state.isOpen}
          disabled={pending || !editable}
          onCheckedChange={(v) => void onToggle(v)}
          aria-label={tx("store.open_now")}
        />
      </CardContent>
    </Card>
  );
}
