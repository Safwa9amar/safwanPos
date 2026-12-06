"use client";

import Link from "next/link";
import { History, Plus, RefreshCw, Smartphone, Ticket, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { getFlexyBalance } from "@/app/flexy/actions";
import { LoadError, PageHeader } from "@/components/blink-cash/shared";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCurrency } from "@/hooks/use-currency";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyBalance, FlexyCategory, FlexyOrder } from "@/lib/blink/types/flexy";
import { FLEXY_OVERVIEW_KEY, FLEXY_TILL_ROLES } from "@/lib/offline/services";
import { SnapshotFetchError } from "@/lib/offline/snapshots";
import { loadFlexyOverview } from "@/lib/offline/services-loaders";

import { CardsPanel } from "./cards-panel";
import { CardsSuccess } from "./cards-success";
import { OrderStatus } from "./order-status";
import { Ltr } from "./shared";
import { TopupPanel } from "./topup-panel";

type View =
  | { kind: "sell" }
  | { kind: "topup"; order: FlexyOrder }
  | { kind: "cards"; orders: FlexyOrder[]; category: FlexyCategory };

/**
 * /flexy: balance chip, Flexy | Cards tabs, then the live status / the bought cards.
 * Offline: the saved balance and catalog can be looked at (with the "as of" line), but sending a top-up and buying cards are online only.
 */
export function FlexyPageClient() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { user } = useAuth();
  const router = useRouter();
  const { db } = useSync();
  // Blink switched Flexy off (`flexy_unavailable`): the saved overview must not keep offering top-ups and cards, so it is dropped and the
  // till opens instead (what the page did before it became a saved page).
  const [unavailable, setUnavailable] = useState(false);
  const snap = useSnapshot(
    FLEXY_OVERVIEW_KEY,
    async () => {
      try {
        return await loadFlexyOverview();
      } catch (e) {
        if (e instanceof SnapshotFetchError && e.code === "flexy_unavailable") {
          if (db) await db.snapshots.delete(FLEXY_OVERVIEW_KEY).catch(() => undefined);
          setUnavailable(true);
        }
        throw e;
      }
    },
    { minRole: FLEXY_TILL_ROLES }
  );
  useEffect(() => {
    if (unavailable) router.replace("/pos");
  }, [unavailable, router]);
  // A balance returned by a sale / refresh on this screen is newer than the stored copy it was made on top of.
  const [fresh, setFresh] = useState<{ balance: FlexyBalance; base: string | null } | null>(null);
  const balance = fresh && fresh.base === snap.savedAt ? fresh.balance : (snap.data?.balance ?? null);
  const setBalance = useCallback((b: FlexyBalance) => setFresh({ balance: b, base: snap.savedAt }), [snap.savedAt]);
  const [view, setView] = useState<View>({ kind: "sell" });
  const [tab, setTab] = useState("flexy");

  const refreshBalance = useCallback(async () => {
    const r = await getFlexyBalance();
    if (r.ok) setBalance(r.data);
  }, [setBalance]);

  if (snap.loading || unavailable) return <div className="mx-auto w-full max-w-4xl p-4 md:p-6"><ServicesLoading /></div>;
  if (!snap.data || !balance) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("flexy.title")} />
        {snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <LoadError message={snap.error ?? t("flexy.error.generic")} retryLabel={t("flexy.retry")} onRetry={() => void snap.refresh()} />}
      </div>
    );
  }
  const catalog = snap.data.catalog;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 md:p-6">
      <PageHeader
        title={t("flexy.title")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <OnlineAction messageKey="services.needs.refresh">
              <button
                type="button"
                onClick={() => void refreshBalance()}
                title={t("flexy.refreshBalance")}
                className="inline-flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-semibold shadow-sm hover:bg-muted"
              >
                <Wallet className="h-4 w-4 text-primary" aria-hidden />
                <span>{t("flexy.balanceLabel")}</span>
                <Ltr className="tabular-nums">{formatCurrency(balance.available)}</Ltr>
                <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              </button>
            </OnlineAction>
            {/* Offline the chip is replaced by the saved figure with its date: a balance must never look current when it is not. */}
            <SavedBalance fromCache={snap.fromCache} amount={balance.available} />
            {user?.posRole === "owner" && (
              <Button asChild size="sm">
                <Link href="/flexy/wallet">
                  <Plus className="me-1.5 h-4 w-4" aria-hidden />
                  {t("flexy.wallet.topUp")}
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <Link href="/flexy/history">
                <History className="me-1.5 h-4 w-4" aria-hidden />
                {t("flexy.history.title")}
              </Link>
            </Button>
          </div>
        }
      />
      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />
      <AsOfNote savedAt={snap.savedAt} fromCache={snap.fromCache} kind="balance" />
      {balance.frozen && <p className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t("flexy.error.wallet_frozen")}</p>}

      {view.kind === "topup" ? (
        <OrderStatus
          initial={view.order}
          onNew={() => setView({ kind: "sell" })}
          onOrder={(o) => {
            if (o.status === "refunded" || o.status === "sent") void refreshBalance();
          }}
        />
      ) : view.kind === "cards" ? (
        <CardsSuccess orders={view.orders} category={view.category} onNew={() => setView({ kind: "sell" })} />
      ) : (
        <Tabs value={tab} onValueChange={setTab} className="space-y-5">
          <TabsList className="h-14 w-full max-w-md">
            <TabsTrigger value="flexy" className="h-11 flex-1 gap-2 text-base">
              <Smartphone className="h-5 w-5" aria-hidden />
              {t("flexy.tabFlexy")}
            </TabsTrigger>
            <TabsTrigger value="cards" className="h-11 flex-1 gap-2 text-base">
              <Ticket className="h-5 w-5" aria-hidden />
              {t("flexy.tabCards")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="flexy">
            <TopupPanel
              catalog={catalog}
              balance={balance}
              onSent={(order, b) => {
                setBalance(b);
                setView({ kind: "topup", order });
              }}
            />
          </TabsContent>
          <TabsContent value="cards">
            <CardsPanel
              catalog={catalog}
              balance={balance}
              onBought={(orders, category, b) => {
                setBalance(b);
                setView({ kind: "cards", orders, category });
              }}
            />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function SavedBalance({ fromCache, amount }: { fromCache: boolean; amount: number }) {
  const online = useServicesOnline();
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  if (online || !fromCache) return null;
  return (
    <span className="inline-flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-semibold shadow-sm">
      <Wallet className="h-4 w-4 text-primary" aria-hidden />
      <span>{t("flexy.balanceLabel")}</span>
      <Ltr className="tabular-nums">{formatCurrency(amount)}</Ltr>
    </span>
  );
}
