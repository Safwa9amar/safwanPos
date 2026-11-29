import { ArrowDownRight, ArrowUpRight } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import type { DashHeadline } from "@/lib/blink/types/dashboard";
import { cn } from "@/lib/utils";

/** The big number block at the top of every tab (label, value, delta chip, one line of context). */
export function HeadlineCard({ headline }: { headline: DashHeadline }) {
  const { label, value, delta, deltaDir, sub } = headline;
  const Arrow = deltaDir === "down" ? ArrowDownRight : ArrowUpRight;
  return (
    <Card>
      <CardContent className="space-y-1.5 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-3xl font-extrabold leading-tight" dir="auto">
            {value}
          </p>
          {delta && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-bold",
                deltaDir === "down" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"
              )}
            >
              <Arrow className="h-3.5 w-3.5" aria-hidden />
              <bdi>{delta}</bdi>
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}
