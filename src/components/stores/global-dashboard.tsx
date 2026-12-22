"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { getGlobalDashboard } from "@/app/stores/actions";
import { ChartCard, type ChartMode } from "@/components/dashboard/chart-card";
import { DashboardState } from "@/components/dashboard/dashboard-state";
import { DataTable } from "@/components/dashboard/data-table";
import { HeadlineCard } from "@/components/dashboard/headline-card";
import { HorizontalBarList } from "@/components/dashboard/hbar-list";
import { InStoreCard } from "@/components/dashboard/in-store-card";
import { InsightCard } from "@/components/dashboard/insight-card";
import { PeriodSelector } from "@/components/dashboard/period-selector";
import { useDashboardData } from "@/components/dashboard/use-dashboard-data";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import {
  COMPARISON_COLUMNS,
  comparisonRows,
  type GlobalDashboardData,
  type GlobalStoreRow,
  type GlobalTab,
  leaderboard,
  METRIC_COLUMN,
} from "@/lib/blink/types/dashboard";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

function GlobalTabScene({ tab, stores, inStore }: { tab: GlobalTab; stores: GlobalStoreRow[]; inStore: GlobalDashboardData["inStore"] }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const [mode, setMode] = useState<ChartMode>("chart");

  const board = leaderboard(stores, tab.metric);
  const overview = tab.tableMode === "comparison";
  // Overview: the full store x metric comparison, plus each store's walk-in revenue.
  const columns = overview
    ? [
        ...COMPARISON_COLUMNS.map((k, i) => ({ label: tx(`dashboard.col.${k}`), align: i === 0 ? ("left" as const) : ("right" as const) })),
        { label: tx("dashboard.col.in_store"), align: "right" as const },
      ]
    : [
        { label: tx("dashboard.col.store"), align: "left" as const },
        { label: tx(`dashboard.col.${METRIC_COLUMN[tab.metric]}`), align: "right" as const },
      ];
  const rows = overview
    ? comparisonRows(stores).map((r, i) => [...r, formatMoney(stores[i].in_store_revenue, language, 0)])
    : board.map((r) => [r.label, r.display]);

  return (
    <div className="space-y-4">
      <HeadlineCard headline={tab.headline} />
      {(tab.key === "overview" || tab.key === "revenue") && <InStoreCard data={inStore} />}
      <ChartCard
        title={tab.leaderboardTitle}
        mode={mode}
        onModeChange={setMode}
        aiComment={tab.aiComment}
        chart={
          board.length > 0 ? (
            <HorizontalBarList rows={board.map((r) => ({ label: r.label, value: r.value, display: r.display, rank: r.rank }))} />
          ) : (
            <p className="empty-text py-10 text-center text-sm text-muted-foreground">{tx("dashboard.no_rows")}</p>
          )
        }
        table={<DataTable columns={columns} rows={rows} empty={tx("dashboard.no_rows")} />}
      />
      <InsightCard insight={tab.insight} />
    </div>
  );
}

/** The all-stores dashboard: every store ranked per metric (`GET /merchant/dashboard/global`). */
export function GlobalDashboard() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { period, data, error, loading, changePeriod, reload } = useDashboardData<GlobalDashboardData>(
    async (p) => getGlobalDashboard(p),
    null
  );
  const [tab, setTab] = useState("");
  const tabs = data?.tabs ?? [];
  const current = tabs.some((x) => x.key === tab) ? tab : (tabs[0]?.key ?? "");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{tx("dashboard.global_title")}</h2>
          {data && <p className="text-sm text-muted-foreground">{tx("dashboard.comparing", { count: data.stores.length })}</p>}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <PeriodSelector value={period} onChange={changePeriod} disabled={loading} />
          <Button variant="outline" size="icon" onClick={() => void reload()} disabled={loading} aria-label={tx("dashboard.refresh")}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {!data ? (
        <DashboardState status={loading ? "loading" : "error"} message={error} onRetry={() => void reload()} retrying={loading} />
      ) : tabs.length === 0 ? (
        <DashboardState status="empty" />
      ) : (
        <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          {error && (
            <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <Tabs value={current} onValueChange={setTab}>
            <TabsList className="h-auto w-full flex-wrap justify-start">
              {tabs.map((x) => (
                <TabsTrigger key={x.key} value={x.key}>
                  {tx(`dashboard.tab.${x.key}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            {tabs.map((x) => (
              <TabsContent key={x.key} value={x.key} className="mt-4">
                <GlobalTabScene key={`${data.period}-${x.key}`} tab={x} stores={data.stores} inStore={data.inStore} />
              </TabsContent>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  );
}
