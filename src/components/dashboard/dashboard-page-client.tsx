"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { getStoreDashboard } from "@/app/dashboard/actions";
import { StoreAvatar } from "@/components/shell/store-avatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import type { DashPeriod, StoreDashboardData } from "@/lib/blink/types/dashboard";
import { cn } from "@/lib/utils";
import { DashboardState } from "./dashboard-state";
import { DashboardTabScene } from "./dashboard-tab-scene";
import { PeriodSelector } from "./period-selector";
import { useDashboardData } from "./use-dashboard-data";

type Tx = (k: string, o?: Record<string, unknown>) => string;

export interface DashboardStoreInfo {
  name: string;
  logo: string | null;
  address: string;
  rating: number;
  reviewCount: number;
  /** Today's shifts ("08:00 - 22:00") or null when closed today. */
  hoursToday: string | null;
  deliveryTime: string | null;
}

/** The app's store dashboard for the till's store: tabs of KPIs, charts and findings per period. */
export function DashboardPageClient({
  store,
  initialPeriod,
  initialData,
  initialError,
}: {
  store: DashboardStoreInfo;
  initialPeriod: DashPeriod;
  initialData: StoreDashboardData | null;
  initialError: string | null;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { user } = useAuth();
  const name = store.name || user?.store.name || "";
  const logo = store.logo ?? user?.store.logo ?? null;
  const { period, data, error, loading, changePeriod, reload } = useDashboardData<StoreDashboardData>(
    async (p) => getStoreDashboard(p),
    { period: initialPeriod, data: initialData, error: initialError }
  );
  const [tab, setTab] = useState<string>("");
  const tabs = data?.tabs ?? [];
  const current = tabs.some((x) => x.key === tab) ? tab : (tabs[0]?.key ?? "");

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <StoreAvatar logo={logo} name={name} className="h-12 w-12 rounded-2xl" />
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold">{tx("dashboard.title")}</h1>
            <p className="truncate text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{name}</span>
              {store.rating > 0 && (
                <span>
                  {" · "}
                  <bdi>{store.rating.toFixed(1)}★</bdi> ({store.reviewCount})
                </span>
              )}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {[store.address, store.hoursToday, store.deliveryTime].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          {error && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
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
                {/* Remount per period so the Chart / Table switch resets with the data. */}
                <DashboardTabScene key={`${data.period}-${x.key}`} tab={x} inStore={data.inStore} />
              </TabsContent>
            ))}
          </Tabs>
        </div>
      )}
    </div>
  );
}
