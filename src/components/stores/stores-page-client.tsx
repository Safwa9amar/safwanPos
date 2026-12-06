"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";

import type { StoresPageData } from "@/app/stores/actions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { switchStore } from "@/lib/blink/auth-actions";
import { sortStores, toStoreCard } from "@/lib/blink/types/stores";
import { GlobalDashboard } from "./global-dashboard";
import { StoreCard } from "./store-card";
import { clearLocalSession } from "@/lib/offline/session";
import { NeedsInternet } from "@/components/offline/needs-internet";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";

type Tx = (k: string, o?: Record<string, unknown>) => string;
export type StoresView = "stores" | "dashboard";

/** My stores: every store of the owner as a card, plus the all-stores dashboard. */
export function StoresPageClient({ data, initialView, onRetry }: { data: StoresPageData; initialView: StoresView; /** Offline-aware retry (refetch the saved list); default: re-render the server page. */ onRetry?: () => void }) {
  const { t } = useTranslation();
  const online = useCanActOnline();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const router = useRouter();
  const [view, setView] = useState<StoresView>(initialView);
  const [busyId, setBusyId] = useState<string | null>(null);

  const cards = useMemo(() => sortStores(data.stores.map((s) => toStoreCard(s)), data.currentId), [data.stores, data.currentId]);

  const onView = (next: string) => {
    setView(next as StoresView);
    // Keep ?view= in the URL (no server round trip) so a refresh lands on the same tab.
    window.history.replaceState(null, "", next === "dashboard" ? "/stores?view=dashboard" : "/stores");
  };

  const onSwitch = async (id: string) => {
    // The local database is per store and the new session comes from the server: never offline.
    if (!online) return;
    setBusyId(id);
    const res = await switchStore(id);
    setBusyId(null);
    if (!res.ok) {
      toast({ variant: "destructive", title: tx("stores.switch_failed"), description: res.error });
      return;
    }
    void clearLocalSession();
    const name = cards.find((c) => c.id === id)?.name ?? "";
    toast({ title: tx("stores.switched", { store: name }) });
    // The session cookies changed: re-render the shell (sidebar store card) and this page.
    router.refresh();
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{tx("stores.title")}</h1>
          <p className="text-sm text-muted-foreground">{tx("stores.subtitle")}</p>
        </div>
        <Button asChild size="lg">
          <Link href="/stores/new">
            <Plus className="me-2 h-4 w-4" />
            {tx("stores.create")}
          </Link>
        </Button>
      </div>

      {!online && <OfflineNote messageKey="storesArea.switch_offline" />}

      <Tabs value={view} onValueChange={onView}>
        <TabsList>
          <TabsTrigger value="stores">{tx("stores.tab_stores")}</TabsTrigger>
          <TabsTrigger value="dashboard">{tx("stores.tab_dashboard")}</TabsTrigger>
        </TabsList>

        <TabsContent value="stores" className="mt-4">
          {data.error ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-10 text-center" role="alert">
              <p className="font-semibold">{tx("stores.load_failed")}</p>
              <p className="text-sm text-muted-foreground">{data.error}</p>
              <Button variant="outline" onClick={() => (onRetry ? onRetry() : router.refresh())}>
                <RefreshCw className="me-2 h-4 w-4" />
                {tx("stores.retry")}
              </Button>
            </div>
          ) : cards.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-10 text-center">
              <p className="text-lg font-bold">{tx("stores.empty_title")}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{tx("stores.empty_desc")}</p>
              <Button asChild>
                <Link href="/stores/new">{tx("stores.create")}</Link>
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {cards.map((s) => (
                <StoreCard
                  key={s.id}
                  store={s}
                  isCurrent={s.id === data.currentId}
                  switching={busyId === s.id}
                  disabled={busyId !== null || !online}
                  onSwitch={(id) => void onSwitch(id)}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="dashboard" className="mt-4">
          {/* Mounted only once opened: it loads on first view. */}
          {view === "dashboard" && (
            <NeedsInternet title={tx("storesArea.dashboard.offline_title")} body={tx("storesArea.dashboard.offline_body")}>
              <GlobalDashboard />
            </NeedsInternet>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
