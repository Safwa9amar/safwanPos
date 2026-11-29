"use client";

import { Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

export type ChartMode = "chart" | "table";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** A KPI visualization with the Chart / Table switch and the Blink AI comment under it. */
export function ChartCard({
  title,
  mode,
  onModeChange,
  chart,
  table,
  aiComment,
}: {
  title: string;
  mode: ChartMode;
  onModeChange: (m: ChartMode) => void;
  chart: ReactNode;
  table: ReactNode;
  aiComment: string;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="min-w-0 truncate text-sm font-semibold text-muted-foreground">{title}</h3>
          <div role="radiogroup" aria-label={tx("dashboard.view_label")} className="inline-flex rounded-full bg-muted p-1">
            {(["chart", "table"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => onModeChange(m)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  mode === m ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tx(`dashboard.${m}`)}
              </button>
            ))}
          </div>
        </div>
        <div>{mode === "chart" ? chart : table}</div>
        <div className="flex items-start gap-2 rounded-xl bg-primary/10 p-3 text-sm text-primary">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>
            <span className="me-1.5 text-[10px] font-extrabold tracking-wider opacity-70">{tx("dashboard.blink_ai")}</span>
            {aiComment}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
