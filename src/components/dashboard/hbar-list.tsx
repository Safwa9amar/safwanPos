import { cn } from "@/lib/utils";

export interface HBarRow {
  label: string;
  /** Magnitude: the bar width is relative to the biggest row. */
  value: number;
  /** Value as shown ("71K Da", "4.8★"). */
  display: string;
  /** 1-based rank: adds the leading badge of the store leaderboards. */
  rank?: number;
}

/** Ranked horizontal bars: top products, bundles, rating split and the store leaderboards. */
export function HorizontalBarList({ rows }: { rows: HBarRow[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3">
      {rows.map((row, i) => (
        <li key={`${row.label}-${i}`} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
          <div className="flex min-w-0 items-center gap-2">
            {row.rank != null && (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                {row.rank}
              </span>
            )}
            <span className="truncate text-sm font-medium" dir="auto">
              {row.label}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-primary/10" aria-hidden>
            <div className={cn("h-full origin-left animate-grow-x rounded-full bg-primary rtl:origin-right")} style={{ width: `${Math.max(4, (row.value / max) * 100)}%` }} />
          </div>
          <span className="text-sm font-bold tabular-nums" dir="auto">
            {row.display}
          </span>
        </li>
      ))}
    </ul>
  );
}
