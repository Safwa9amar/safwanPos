"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import { getStore } from "@/app/store/actions";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
}: {
  initialStore: ApiMerchantStore | null;
  initialError: string | null;
  initialTab: StoreTab;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const [store, setStore] = useState(initialStore);
  const [error, setError] = useState(initialError);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<StoreTab>(initialTab);
  // Bumped on reload so the tab forms re-read the fresh store.
  const [version, setVersion] = useState(0);

  const reload = async () => {
    setLoading(true);
    const res = await getStore();
    setLoading(false);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    setError(null);
    setStore(res.store);
    setVersion((v) => v + 1);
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
          <StatusBanner store={store} onStore={setStore} onReload={() => void reload()} editable />
          <OpenNowCard store={store} onStore={setStore} editable />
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
              <InfoTab key={`i${version}`} store={store} onStore={setStore} editable />
            </TabsContent>
            <TabsContent value="hours" className="mt-4">
              <HoursTab key={`h${version}`} store={store} onStore={setStore} editable />
            </TabsContent>
            <TabsContent value="delivery" className="mt-4">
              <DeliveryTab key={`d${version}`} store={store} onStore={setStore} editable />
            </TabsContent>
            <TabsContent value="documents" className="mt-4">
              <DocumentsTab store={store} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
