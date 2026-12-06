"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import { getStore } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { STORE_TABS, type StoreTab } from "@/lib/store-required-actions";
import { DeliveryTab } from "./delivery-tab";
import { DocumentsTab } from "./documents-tab";
import { HoursTab } from "./hours-tab";
import { InfoTab } from "./info-tab";
import { OpenNowCard } from "./open-now-card";
import { RequiredActionsPanel } from "./required-actions-panel";
import { StatusBanner } from "./status-banner";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Store settings: status, open-now switch, required actions and the info / hours / delivery / documents tabs. */
export function StorePageClient({
  initialStore,
  initialError,
  initialTab,
  onSaved,
}: {
  initialStore: ApiMerchantStore | null;
  initialError: string | null;
  initialTab: StoreTab;
  /** The store changed here (saved, resubmitted): the offline layer refreshes its saved copy. */
  onSaved?: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  // Every change (info, hours, open now, status) is sent to Blink and reviewed there, or customer-facing: online only.
  const online = useCanActOnline();
  // Bumped on reload so the tab forms re-read the fresh store.
  const [version, setVersion] = useState(0);
  const [store, setStoreState] = useState(initialStore);
  const setStore = (next: ApiMerchantStore) => {
    setStoreState(next);
    onSaved?.();
  };
  // A fresher saved copy arrived (the background refetch after the first paint): show it, and reset the forms only if it differs.
  const [seenStore, setSeenStore] = useState(initialStore);
  if (seenStore !== initialStore) {
    setSeenStore(initialStore);
    if (initialStore && JSON.stringify(initialStore) !== JSON.stringify(store)) {
      setStoreState(initialStore);
      setVersion((v) => v + 1);
    }
  }
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<StoreTab>(initialTab);

  const reload = async () => {
    setLoading(true);
    const res = await getStore();
    setLoading(false);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setError(null);
    setStoreState(res.store);
    setVersion((v) => v + 1);
    onSaved?.();
  };

  // A required-action link (/store?tab=hours) re-renders the page with a new initialTab.
  const [seenTab, setSeenTab] = useState(initialTab);
  if (seenTab !== initialTab) {
    setSeenTab(initialTab);
    setTab(initialTab);
  }

  const onTab = (next: string) => {
    setTab(next as StoreTab);
    // Keep ?tab= in the URL (no server round trip) so a refresh lands on the same tab.
    window.history.replaceState(null, "", `/store?tab=${next}`);
  };

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">{tx("store.title")}</h1>
        <p className="text-sm text-muted-foreground">{tx("store.subtitle")}</p>
      </div>

      {!online && store && <OfflineNote />}

      {!store ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border p-10 text-center">
          <p className="text-sm text-muted-foreground">{error ?? tx("store.load_failed")}</p>
          <Button variant="outline" onClick={() => void reload()} disabled={loading}>
            {loading ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <RefreshCw className="me-2 h-4 w-4" />}
            {tx("store.retry")}
          </Button>
        </div>
      ) : (
        <>
          <StatusBanner store={store} onStore={setStore} onReload={() => void reload()} editable={online} />
          <OpenNowCard store={store} onStore={setStore} editable={online} />
          <RequiredActionsPanel />
          <Tabs value={tab} onValueChange={onTab}>
            <TabsList className="h-auto w-full flex-wrap justify-start">
              {STORE_TABS.map((k) => (
                <TabsTrigger key={k} value={k}>
                  {tx(`store.tab.${k}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview" className="mt-4">
              <InfoTab key={`i${version}`} store={store} onStore={setStore} editable={online} />
            </TabsContent>
            <TabsContent value="hours" className="mt-4">
              <HoursTab key={`h${version}`} store={store} onStore={setStore} editable={online} />
            </TabsContent>
            <TabsContent value="delivery" className="mt-4">
              <DeliveryTab key={`d${version}`} store={store} />
            </TabsContent>
            <TabsContent value="documents" className="mt-4">
              {/* Uploads and the save go to Blink for verification: disabled while offline. */}
              <fieldset disabled={!online} className="m-0 min-w-0 border-0 p-0">
                <DocumentsTab store={store} />
              </fieldset>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
