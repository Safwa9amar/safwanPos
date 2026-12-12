"use client";

import { useMemo, useState } from "react";
import { Info, Loader2, Plus, X } from "lucide-react";

import { updateStore } from "@/app/store/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import {
  createDefaultHours,
  DAY_ORDER,
  type DayKey,
  hoursPatch,
  overridePatch,
  storeOpenState,
  hoursSet,
  sameHours,
  toWeekHours,
  validateHours,
  type WeekHours,
} from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { notifyStoreChanged } from "./use-polled";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Weekly hours (several shifts per day) + the Manual Override, as the app's Working Hours tab. */
export function HoursTab({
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

  const initialHours = useMemo(
    () => (hoursSet(store.hours) || store.hours ? toWeekHours(store.hours) : createDefaultHours()),
    [store.hours]
  );
  const [hours, setHours] = useState<WeekHours>(initialHours);
  const [override, setOverride] = useState(store.manual_override);
  // With the override on, this is the forced live status (mirrors is_open).
  const [forcedOpen, setForcedOpen] = useState(store.is_open);
  // The override is applied at once (see applyOverride); when the store changes elsewhere (the Open now switch), follow it.
  const [seen, setSeen] = useState({ override: store.manual_override, open: store.is_open });
  if (seen.override !== store.manual_override || seen.open !== store.is_open) {
    setSeen({ override: store.manual_override, open: store.is_open });
    setOverride(store.manual_override);
    setForcedOpen(store.is_open);
  }
  const [applying, setApplying] = useState(false);
  const [info, setInfo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);

  const errors = validateHours(hours);
  const errorByDay = new Map(errors.map((e) => [e.day, e.code]));
  // Only the weekly hours wait for "Save changes": the override saves itself.
  const dirty = !sameHours(hours, initialHours);

  /** Manual override: sent at once (the Save button is far below, under the seven days). Put back if Blink refuses. */
  const applyOverride = async (nextOverride: boolean, nextOpen: boolean) => {
    setOverride(nextOverride);
    setForcedOpen(nextOpen);
    setApplying(true);
    const res = await updateStore(overridePatch(nextOverride, nextOpen));
    setApplying(false);
    if ("error" in res) {
      setOverride(store.manual_override);
      setForcedOpen(store.is_open);
      toast({ variant: "destructive", title: tx("store.save_failed"), description: res.error });
      return;
    }
    onStore(res.store);
    notifyStoreChanged();
    toast({ title: tx("store.saved") });
  };

  const setDay = (day: DayKey, fn: (d: WeekHours[DayKey]) => WeekHours[DayKey]) =>
    setHours((h) => ({ ...h, [day]: fn(h[day]) }));

  const toggleDay = (day: DayKey) =>
    setDay(day, (d) => ({
      enabled: !d.enabled,
      // Turning a day on with no shift gives it the default one.
      shifts: !d.enabled && d.shifts.length === 0 ? [{ open: "08:00", close: "22:00" }] : d.shifts,
    }));

  const onSave = async () => {
    if (errors.length > 0) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    const res = await updateStore(hoursPatch(hours, override, forcedOpen));
    setSaving(false);
    if ("error" in res) {
      toast({ variant: "destructive", title: tx("store.save_failed"), description: res.error });
      return;
    }
    onStore(res.store);
    setShowErrors(false);
    notifyStoreChanged();
    toast({ title: tx("store.saved") });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="font-semibold">{tx("store.manual_override")}</p>
                <button
                  type="button"
                  onClick={() => setInfo(true)}
                  aria-label={tx("store.manual_override_info_title")}
                  className="rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Info className="h-4 w-4" />
                </button>
              </div>
              <p className="text-sm text-muted-foreground">{tx("store.manual_override_sub")}</p>
            </div>
            <Switch
              checked={override}
              // Turning it on keeps the store as it is right now, until Open / Closed is chosen.
              onCheckedChange={(v) => void applyOverride(v, v ? storeOpenState(store).isOpen : forcedOpen)}
              disabled={!editable || applying}
              aria-label={tx("store.manual_override")}
            />
          </div>
          {override && (
            <div className="space-y-3 border-t pt-3">
              <p className="text-sm text-muted-foreground">{tx("store.manual_override_hint")}</p>
              <div className="grid max-w-xs grid-cols-2 gap-2">
                {([true, false] as const).map((v) => (
                  <Button
                    key={String(v)}
                    type="button"
                    variant={forcedOpen === v ? "default" : "outline"}
                    className={cn(forcedOpen === v && (v ? "bg-success text-success-foreground hover:bg-success/90" : ""))}
                    disabled={!editable || applying}
                    onClick={() => forcedOpen !== v && void applyOverride(true, v)}
                  >
                    {v ? tx("store.open") : tx("store.closed")}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>{tx("store.hours.hint")}</AlertDescription>
      </Alert>

      <Card>
        <CardContent className="divide-y p-0">
          {DAY_ORDER.map((day) => {
            const d = hours[day];
            const code = errorByDay.get(day);
            return (
              <div key={day} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                <div className="flex items-center gap-3 sm:w-44">
                  <Switch
                    checked={d.enabled}
                    onCheckedChange={() => toggleDay(day)}
                    disabled={!editable}
                    aria-label={tx("store.hours.day_toggle", { day: tx(`store.days.${day}`) })}
                  />
                  <span className={cn("font-medium", !d.enabled && "text-muted-foreground")}>
                    {tx(`store.days.${day}`)}
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  {!d.enabled ? (
                    <p className="text-sm text-muted-foreground">{tx("store.hours.day_closed")}</p>
                  ) : (
                    <>
                      {d.shifts.map((s, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-2">
                          <label className="sr-only" htmlFor={`${day}-o-${i}`}>
                            {tx("store.hours.opens_at")}
                          </label>
                          <Input
                            id={`${day}-o-${i}`}
                            type="time"
                            dir="ltr"
                            value={s.open}
                            disabled={!editable}
                            onChange={(e) =>
                              setDay(day, (x) => ({
                                ...x,
                                shifts: x.shifts.map((y, j) => (j === i ? { ...y, open: e.target.value } : y)),
                              }))
                            }
                            className="w-32"
                          />
                          <span aria-hidden className="text-muted-foreground">
                            -
                          </span>
                          <label className="sr-only" htmlFor={`${day}-c-${i}`}>
                            {tx("store.hours.closes_at")}
                          </label>
                          <Input
                            id={`${day}-c-${i}`}
                            type="time"
                            dir="ltr"
                            value={s.close}
                            disabled={!editable}
                            onChange={(e) =>
                              setDay(day, (x) => ({
                                ...x,
                                shifts: x.shifts.map((y, j) => (j === i ? { ...y, close: e.target.value } : y)),
                              }))
                            }
                            className="w-32"
                          />
                          {editable && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={tx("store.hours.remove_shift")}
                              onClick={() => setDay(day, (x) => ({ ...x, shifts: x.shifts.filter((_, j) => j !== i) }))}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                      {editable && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-primary"
                          onClick={() =>
                            setDay(day, (x) => ({ ...x, shifts: [...x.shifts, { open: "08:00", close: "22:00" }] }))
                          }
                        >
                          <Plus className="me-1 h-4 w-4" />
                          {tx("store.hours.add_shift")}
                        </Button>
                      )}
                    </>
                  )}
                  {showErrors && code && (
                    <p className="text-sm text-destructive" role="alert">
                      {tx(`store.hours.error.${code}`, { day: tx(`store.days.${day}`) })}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void onSave()} disabled={!dirty || saving}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {saving ? tx("store.saving") : tx("store.save")}
          </Button>
          {showErrors && errors.length > 0 && (
            <p className="text-sm text-destructive">{tx("store.hours.fix_errors")}</p>
          )}
        </div>
      )}

      <Dialog open={info} onOpenChange={setInfo}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tx("store.manual_override_info_title")}</DialogTitle>
            <DialogDescription>{tx("store.manual_override_info_body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setInfo(false)}>{tx("store.got_it")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
