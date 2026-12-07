"use client";

import { useState } from "react";

import { useTranslation } from "@/hooks/use-translation";
import type { DashTab, InStoreView } from "@/lib/blink/types/dashboard";
import { type ChartMode, ChartCard } from "./chart-card";
import { VerticalBarChart } from "./bar-chart";
import { DataTable } from "./data-table";
import { HeadlineCard } from "./headline-card";
import { HorizontalBarList } from "./hbar-list";
import { InStoreCard } from "./in-store-card";
import { InsightCard } from "./insight-card";
import { MiniStats } from "./mini-stats";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** One store-dashboard tab: headline, (revenue: in-store card), chart or table, findings. */
export function DashboardTabScene({ tab, inStore }: { tab: DashTab; inStore: InStoreView }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const [mode, setMode] = useState<ChartMode>("chart");

  return (
    <div className="space-y-4">
      <HeadlineCard headline={tab.headline} />
      {tab.key === "revenue" && <InStoreCard data={inStore} />}
      {tab.miniStats && tab.miniStats.length > 0 && <MiniStats stats={tab.miniStats} />}
      <ChartCard
        title={tab.chartTitle}
        mode={mode}
        onModeChange={setMode}
        aiComment={tab.aiComment}
        chart={
          tab.chartType === "vbars" ? (
            (tab.vbars?.length ?? 0) > 0 ? (
              <VerticalBarChart data={tab.vbars ?? []} title={tab.chartTitle} />
            ) : (
              <p className="empty-text py-10 text-center text-sm text-muted-foreground">{tx("dashboard.no_rows")}</p>
            )
          ) : (tab.hbars?.length ?? 0) > 0 ? (
            <HorizontalBarList rows={tab.hbars ?? []} />
          ) : (
            <p className="empty-text py-10 text-center text-sm text-muted-foreground">{tx("dashboard.no_rows")}</p>
          )
        }
        table={
          <DataTable
            columns={tab.table.columns.map((c) => ({ label: tx(`dashboard.col.${c.key}`), align: c.align }))}
            rows={tab.table.rows}
            empty={tx("dashboard.no_rows")}
          />
        }
      />
      <InsightCard insight={tab.insight} />
    </div>
  );
}
