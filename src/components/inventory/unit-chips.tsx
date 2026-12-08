"use client";

import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

interface Props<U extends string> {
  units: readonly U[];
  value: U;
  onChange: (unit: U) => void;
  labelledBy?: string;
}

/** The unit as a row of chips: one tap instead of a dropdown. */
export function UnitChips<U extends string>({ units, value, onChange, labelledBy }: Props<U>) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-wrap gap-1.5">
      {units.map((unit) => {
        const on = unit === value;
        return (
          <button
            key={unit}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(unit)}
            className={cn(
              "press rounded-full border-[1.5px] px-3.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-muted"
            )}
          >
            {t(`units.${unit}` as any)}
          </button>
        );
      })}
    </div>
  );
}
