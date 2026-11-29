"use client";

import Link from "next/link";
import { Lightbulb } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import { ctaHref, type DashInsight } from "@/lib/blink/types/dashboard";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Per-tab findings and the one recommended action (opens the matching POS page). */
export function InsightCard({ insight }: { insight: DashInsight }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { heading, bullets, recommendation } = insight;
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-warning" aria-hidden />
          <h3 className="text-sm font-bold">{heading}</h3>
        </div>
        <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
          {bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-accent p-3">
          <p className="min-w-0 flex-1 text-sm font-medium">{recommendation.text}</p>
          <Button asChild size="sm">
            <Link href={ctaHref(recommendation.cta)}>{tx(`dashboard.cta.${recommendation.cta}`)}</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
