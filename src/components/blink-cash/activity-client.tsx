"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getCashEntries } from "@/app/blink-cash/wallet-actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCashWallet } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { ENTRY_DIRECTIONS, type EntryDirection } from "@/lib/blink/types/cash-wallet";
import type { WalletEntry } from "@/lib/blink/types/flexy";

import { LoadError, PageHeader } from "./shared";
import { WalletEntryList } from "./wallet-entries";

interface Loaded {
  /** The view these rows belong to: the filter, and the saved copy they continue (a refresh starts over). */
  direction: EntryDirection;
  base: string | null;
  items: WalletEntry[];
  page: number;
  total: number;
}

/**
 * /blink-cash/activity — every movement of the wallet, newest first: order earnings, Flexy purchases and refunds, top-ups,
 * withdrawals, staff adjustments. A row opens what happened. Offline: the saved first page of "All"; the filters and older
 * pages need the internet.
 */
export function ActivityClient() {
  const { t } = useTranslation();
  const online = useServicesOnline();
  const wallet = useCashWallet();
  const [direction, setDirection] = useState<EntryDirection>("all");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  // "More" failed (shown under the list), and the first page of a filtered view that failed (its filter + try).
  const [failed, setFailed] = useState(false);
  const [firstFailed, setFirstFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const savedAt = wallet.savedAt ?? null;
  const mine = loaded && loaded.direction === direction && loaded.base === savedAt ? loaded : null;

  // A filtered view is asked from the server (the saved copy holds "All" only).
  useEffect(() => {
    if (direction === "all" || !online) return;
    let cancelled = false;
    void getCashEntries(1, direction).then((r) => {
      if (cancelled) return;
      if (r.ok) setLoaded({ direction, base: savedAt, items: r.data.items, page: 1, total: r.data.total });
      else setFirstFailed(`${direction}:${attempt}`);
    });
    return () => {
      cancelled = true;
    };
  }, [direction, online, savedAt, attempt]);

  const first = direction === "all" ? (wallet.data?.entries ?? null) : null;
  const items = direction === "all" ? [...(first?.items ?? []), ...(mine?.items ?? [])] : (mine?.items ?? []);
  const total = mine?.total ?? first?.total ?? 0;

  const more = async () => {
    setBusy(true);
    setFailed(false);
    const page = (mine?.page ?? 1) + 1;
    const r = await getCashEntries(page, direction);
    setBusy(false);
    if (!r.ok) return setFailed(true);
    setLoaded({ direction, base: savedAt, items: [...(mine?.items ?? []), ...r.data.items], page, total: r.data.total });
  };

  const header = <PageHeader title={t("money.wallet_activity_title")} subtitle={t("money.wallet_activity_subtitle")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />;

  if (wallet.loading) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
        {header}
        <ServicesLoading />
      </div>
    );
  }
  if (!wallet.data) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
        {header}
        {wallet.notSaved ? <NotSavedYet onRetry={() => void wallet.refresh()} /> : <LoadError message={t("money.wallet_load_error")} retryLabel={t("money.retry")} onRetry={() => void wallet.refresh()} />}
      </div>
    );
  }

  const waiting = direction !== "all" && !mine;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      {header}
      <SavedDataNote savedAt={wallet.savedAt} fromCache={wallet.fromCache} />
      <AsOfNote savedAt={wallet.savedAt} fromCache={wallet.fromCache} kind="balance" />

      <Tabs
        value={direction}
        onValueChange={(v) => {
          setDirection(v as EntryDirection);
          setFailed(false);
        }}
      >
        <TabsList className="h-auto flex-wrap">
          {ENTRY_DIRECTIONS.map((d) => (
            <TabsTrigger key={d} value={d}>
              {t(`money.wallet_filter_${d}` as never)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {waiting ? (
        !online ? (
          <p className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">{t("services.needs.walletFilter")}</p>
        ) : firstFailed === `${direction}:${attempt}` ? (
          <LoadError message={t("money.wallet_load_error")} retryLabel={t("money.retry")} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <ServicesLoading />
        )
      ) : (
        <>
          <Card className="p-2">
            {items.length === 0 ? (
              <p className="empty-text py-10 text-center text-sm text-muted-foreground">{t("money.wallet_activity_empty")}</p>
            ) : (
              <WalletEntryList entries={items} />
            )}
          </Card>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t("money.wallet_load_error")}
            </p>
          )}
          {items.length < total && (
            <OnlineAction messageKey="services.needs.walletMore">
              <Button variant="outline" className="w-full" onClick={() => void more()} disabled={busy}>
                {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
                {t("money.wallet_more")}
              </Button>
            </OnlineAction>
          )}
        </>
      )}
    </div>
  );
}
