"use client";

import { useTranslation } from "@/hooks/use-translation";
import { DASH_PERIODS, type DashPeriod } from "@/lib/blink/types/dashboard";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Today / this week / this month / this year, as a segmented pill control (a 2 × 2 grid on a phone, so every language fits). */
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
    <div role="radiogroup" aria-label={tx("dashboard.period_label")} className="grid flex-1 grid-cols-2 gap-1 rounded-2xl bg-muted p-1 sm:inline-flex sm:flex-none sm:rounded-full">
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
              "whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition-colors sm:rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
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
