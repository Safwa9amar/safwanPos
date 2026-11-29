"use client";

import { useTranslation } from "@/hooks/use-translation";
import { DASH_PERIODS, type DashPeriod } from "@/lib/blink/types/dashboard";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Today / this week / this month / this year, as a segmented pill control. */
export function PeriodSelector({
  value,
  onChange,
  disabled,
}: {
  value: DashPeriod;
  onChange: (p: DashPeriod) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <div role="radiogroup" aria-label={tx("dashboard.period_label")} className="inline-flex flex-wrap gap-1 rounded-full bg-muted p-1">
      {DASH_PERIODS.map((p) => {
        const active = p === value;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(p)}
            className={cn(
              "rounded-full px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
              active ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {tx(`dashboard.period.${p}`)}
          </button>
        );
      })}
    </div>
  );
}
