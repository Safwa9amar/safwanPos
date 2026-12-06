"use client";

import { RefreshCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { getStoreDashboard } from "@/app/dashboard/actions";
import { getStore } from "@/app/store/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { StoreAvatar } from "@/components/shell/store-avatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/auth-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { DEFAULT_PERIOD, parsePeriod, type DashPeriod, type StoreDashboardData } from "@/lib/blink/types/dashboard";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { toStoreCard } from "@/lib/blink/types/stores";
import { DASHBOARD_STORE_KEY, dashboardKey, otherDashboardPeriods } from "@/lib/offline/reports-keys";
import { ensureOk } from "@/lib/offline/snapshots";
import { todayHoursLabel } from "@/lib/store-hours";
import { cn } from "@/lib/utils";
import { DashboardState } from "./dashboard-state";
import { DashboardTabScene } from "./dashboard-tab-scene";
import { PeriodSelector } from "./period-selector";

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

const EMPTY_STORE: DashboardStoreInfo = { name: "", logo: null, address: "", rating: 0, reviewCount: 0, hoursToday: null, deliveryTime: null };

/** The store card of the header, from `GET /merchant/stores/{id}` (the same fields the server page used to pick). */
async function loadStoreInfo(): Promise<DashboardStoreInfo> {
  const res = ensureOk(await getStore());
  const s = res.store as unknown as ApiOwnedStore;
  const card = toStoreCard(s);
  return { name: card.name, logo: card.logo, address: card.address, rating: card.rating, reviewCount: card.reviewCount, hoursToday: todayHoursLabel(s.hours), deliveryTime: s.delivery_time?.trim() || null };
}

/** One period of `GET /merchant/dashboard` (throws when it fails: see `ensureOk`). */
const loadPeriod = async (p: DashPeriod): Promise<StoreDashboardData> => ensureOk(await getStoreDashboard(p)).data;

/**
 * The app's store dashboard for the till's store: tabs of KPIs, charts and findings per period. Every period and the store card are
 * saved copies, so it opens offline with what was last saved; the other three periods are saved in the background after one loads.
 */
export function DashboardPageClient() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { user } = useAuth();
  const params = useSearchParams();
  const [period, setPeriod] = useState<DashPeriod>(() => parsePeriod(params?.get("period") ?? DEFAULT_PERIOD));

  const storeSnap = useSnapshot<DashboardStoreInfo>(DASHBOARD_STORE_KEY, loadStoreInfo, { minRole: "admin" });
  const store = storeSnap.data ?? EMPTY_STORE;
  const snap = useSnapshot<StoreDashboardData>(dashboardKey(period), () => loadPeriod(period), {
    minRole: "admin",
    prefetch: () => otherDashboardPeriods(period).map((p) => ({ key: dashboardKey(p), load: () => loadPeriod(p) })),
  });
  const data = snap.data;
  const loading = snap.loading;
  const reload = async () => {
    await Promise.all([snap.refresh(), storeSnap.refresh()]);
  };
  const name = store.name || user?.store.name || "";
  const logo = store.logo ?? user?.store.logo ?? null;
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
          <PeriodSelector value={period} onChange={setPeriod} disabled={loading} />
          <Button variant="outline" size="icon" onClick={() => void reload()} disabled={loading} aria-label={tx("dashboard.refresh")}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {!data && snap.notSaved ? (
        <NotSavedYet onRetry={() => void reload()} />
      ) : !data ? (
        <DashboardState status={loading ? "loading" : "error"} message={snap.error} onRetry={() => void reload()} retrying={loading} />
      ) : tabs.length === 0 ? (
        <DashboardState status="empty" />
      ) : (
        <div className={cn("space-y-4 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />
          {snap.error && <p className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive" role="alert">{snap.error}</p>}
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
