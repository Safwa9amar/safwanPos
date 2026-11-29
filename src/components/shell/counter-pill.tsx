import { formatCount, type CounterTone } from "@/lib/nav-model";
import { cn } from "@/lib/utils";

export const COUNTER_TONES: Record<CounterTone, string> = {
  red: "bg-primary text-primary-foreground",
  amber: "bg-warning/20 text-amber-800 dark:text-warning",
  grey: "bg-muted text-muted-foreground",
};

/** A small live counter ("3", "99+"); renders nothing at 0 / unknown. */
export function CounterPill({
  value,
  tone,
  className,
}: {
  value: number | null | undefined;
  tone: CounterTone;
  className?: string;
}) {
  const text = formatCount(value);
  if (!text) return null;
  return (
    <span className={cn("rounded-full px-2 text-[11px] font-bold leading-5 tabular-nums", COUNTER_TONES[tone], className)}>
      {text}
    </span>
  );
}
