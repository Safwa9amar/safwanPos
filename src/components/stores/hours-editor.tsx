"use client";

import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/hooks/use-translation";
import { DAY_ORDER, type DayKey, type HoursError, type WeekHours } from "@/lib/store-hours";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * Weekly opening hours with several shifts per day (controlled). The create-store wizard keeps the
 * week in memory; the saved store's hours are edited in `/store` (Hours tab).
 */
export function HoursEditor({
  hours,
  onChange,
  errors,
}: {
  hours: WeekHours;
  onChange: (next: WeekHours) => void;
  /** Problems to show (only after a failed Next). */
  errors: HoursError[];
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const byDay = new Map(errors.map((e) => [e.day, e.code]));

  const setDay = (day: DayKey, fn: (d: WeekHours[DayKey]) => WeekHours[DayKey]) => onChange({ ...hours, [day]: fn(hours[day]) });
  const setShift = (day: DayKey, i: number, patch: Partial<{ open: string; close: string }>) =>
    setDay(day, (d) => ({ ...d, shifts: d.shifts.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  return (
    <Card>
      <CardContent className="divide-y p-0">
        {DAY_ORDER.map((day) => {
          const d = hours[day];
          const code = byDay.get(day);
          return (
            <div key={day} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
              <div className="flex items-center gap-3 sm:w-44">
                <Switch
                  checked={d.enabled}
                  onCheckedChange={() =>
                    setDay(day, (x) => ({
                      enabled: !x.enabled,
                      // Turning a day on with no shift gives it the default one.
                      shifts: !x.enabled && x.shifts.length === 0 ? [{ open: "08:00", close: "22:00" }] : x.shifts,
                    }))
                  }
                  aria-label={tx("store.hours.day_toggle", { day: tx(`store.days.${day}`) })}
                />
                <span className={cn("font-medium", !d.enabled && "text-muted-foreground")}>{tx(`store.days.${day}`)}</span>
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
                        <Input id={`${day}-o-${i}`} type="time" dir="ltr" value={s.open} onChange={(e) => setShift(day, i, { open: e.target.value })} className="w-32" />
                        <span aria-hidden className="text-muted-foreground">
                          -
                        </span>
                        <label className="sr-only" htmlFor={`${day}-c-${i}`}>
                          {tx("store.hours.closes_at")}
                        </label>
                        <Input id={`${day}-c-${i}`} type="time" dir="ltr" value={s.close} onChange={(e) => setShift(day, i, { close: e.target.value })} className="w-32" />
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
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-primary"
                      onClick={() => setDay(day, (x) => ({ ...x, shifts: [...x.shifts, { open: "08:00", close: "22:00" }] }))}
                    >
                      <Plus className="me-1 h-4 w-4" />
                      {tx("store.hours.add_shift")}
                    </Button>
                  </>
                )}
                {code && (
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
  );
}
