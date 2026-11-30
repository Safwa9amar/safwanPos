"use client";

import Link from "next/link";
import { History, Plus, RefreshCw, Smartphone, Ticket, Wallet } from "lucide-react";
import { useCallback, useState } from "react";

import { getFlexyBalance, type FlexyResult, type FlexyOverview } from "@/app/flexy/actions";
import { LoadError, PageHeader } from "@/components/blink-cash/shared";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyBalance, FlexyCategory, FlexyOrder } from "@/lib/blink/types/flexy";

import { CardsPanel } from "./cards-panel";
import { CardsSuccess } from "./cards-success";
import { OrderStatus } from "./order-status";
import { Ltr } from "./shared";
import { TopupPanel } from "./topup-panel";

type View =
  | { kind: "sell" }
  | { kind: "topup"; order: FlexyOrder }
  | { kind: "cards"; orders: FlexyOrder[]; category: FlexyCategory };

/** /flexy: balance chip, Flexy | Cards tabs, then the live status / the bought cards. */
export function FlexyPageClient({ result }: { result: FlexyResult<FlexyOverview> }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { user } = useAuth();
  const [balance, setBalance] = useState<FlexyBalance | null>(result.ok ? result.data.balance : null);
  const [view, setView] = useState<View>({ kind: "sell" });
  const [tab, setTab] = useState("flexy");

  const refreshBalance = useCallback(async () => {
    const r = await getFlexyBalance();
    if (r.ok) setBalance(r.data);
  }, []);

  if (!result.ok || !balance) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("flexy.title")} />
        <LoadError message={!result.ok ? result.error : t("flexy.error.generic")} retryLabel={t("flexy.retry")} onRetry={() => window.location.reload()} />
      </div>
    );
  }
  const catalog = result.data.catalog;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 md:p-6">
      <PageHeader
        title={t("flexy.title")}
        action={
          <div className="flex flex-wrap items-center gap-2">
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
