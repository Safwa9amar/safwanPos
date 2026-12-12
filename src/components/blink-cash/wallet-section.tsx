"use client";

import Link from "next/link";
import { ArrowUpRight, Clock, Plus, QrCode, RefreshCw, Wallet } from "lucide-react";

import { Ltr } from "@/components/flexy/shared";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrency } from "@/hooks/use-currency";
import { useCashWallet } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { FEATURES } from "@/lib/features";

import { WalletEntryList } from "./wallet-entries";

const MASK = "••••••";
/** Movements shown before "View all". */
const PREVIEW = 5;

/**
 * The owner's Blink Cash wallet, on top of the Blink Cash page: balance (what online orders paid with Blink Cash credited, plus
 * top-ups, minus Flexy purchases and withdrawals), the actions, the requests waiting for an agent, and the latest movements.
 * A failed load never hides the dues below: it shows its own retry.
 */
export function WalletSection({ hidden }: { hidden: boolean }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const online = useServicesOnline();
  const wallet = useCashWallet();
  const money = (n: number) => (hidden ? MASK : <Ltr>{formatCurrency(n)}</Ltr>);

  if (wallet.loading) return <Skeleton className="h-44 w-full rounded-2xl" />;

  if (!wallet.data) {
    return (
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <Wallet className="h-5 w-5 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t(wallet.notSaved ? "money.wallet_not_saved" : "money.wallet_load_error")}</p>
        <Button variant="outline" size="sm" disabled={!online} onClick={() => void wallet.refresh()}>
          <RefreshCw className="me-2 h-4 w-4" aria-hidden />
          {t("money.retry")}
        </Button>
      </Card>
    );
  }

  const { balance, entries, pending, canWithdraw } = wallet.data;
  const shown = entries.items.slice(0, PREVIEW);

  return (
    <section className="space-y-4" aria-labelledby="cash-wallet">
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
            <Wallet className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="cash-wallet" className="text-sm font-medium text-muted-foreground">
              {t("money.wallet_balance")}
            </h2>
            <p className="break-words text-3xl font-extrabold tabular-nums sm:text-4xl">{money(balance.balance)}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-success/15 px-3 py-1 text-success">
                {t("money.wallet_available")} {money(balance.available)}
              </span>
              {balance.held > 0 && (
                <span className="rounded-full bg-warning/20 px-3 py-1 text-warning-foreground dark:text-warning">
                  {t("money.wallet_held")} {money(balance.held)}
                </span>
              )}
            </div>
            <AsOfNote savedAt={wallet.savedAt} fromCache={wallet.fromCache} kind="balance" className="mt-2" />
          </div>
          <Button variant="ghost" size="icon" disabled={!online} onClick={() => void wallet.refresh()} title={t("money.wallet_refresh")} aria-label={t("money.wallet_refresh")}>
            <RefreshCw className="h-4 w-4" aria-hidden />
          </Button>
        </div>

        {balance.frozen && <p className="rounded-2xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{t("money.wallet_frozen")}</p>}

        <div className="flex flex-wrap gap-2">
          {canWithdraw && !balance.frozen && (
            <OnlineAction messageKey="services.needs.withdraw">
              <Button asChild className="rounded-full">
                <Link href="/blink-cash/withdraw">
                  <ArrowUpRight className="me-2 h-4 w-4" aria-hidden />
                  {t("money.wallet_withdraw")}
                </Link>
              </Button>
            </OnlineAction>
          )}
          {/* Adding money lives on the Flexy wallet page, which exists only while Flexy is switched on. */}
          {FEATURES.flexy && (
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/flexy/wallet">
                <Plus className="me-2 h-4 w-4" aria-hidden />
                {t("money.wallet_add_money")}
              </Link>
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("money.wallet_hint")}</p>
      </Card>

      {pending.map((tx) => (
        <Link
          key={tx.id}
          href={`/blink-cash/withdrawals/${tx.id}`}
          className="flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning/10 p-4 transition-colors hover:bg-warning/20"
        >
          <Clock className="h-5 w-5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t("money.withdraw_waiting_title")}</span>
            <span className="block text-xs text-muted-foreground">
              {t("money.withdraw_waiting_sub")} {money(tx.amount)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
            <QrCode className="h-4 w-4" aria-hidden />
            {t("money.withdraw_show_qr")}
          </span>
        </Link>
      ))}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("money.wallet_activity")}</h2>
          {entries.total > 0 && (
            <Link href="/blink-cash/activity" className="text-sm font-semibold text-primary">
              {t("money.view_all")}
            </Link>
          )}
        </div>
        <Card className="p-2">
          {shown.length === 0 ? (
            <p className="empty-text py-6 text-center text-sm text-muted-foreground">{t("money.wallet_activity_empty")}</p>
          ) : (
            <WalletEntryList entries={shown} hidden={hidden} />
          )}
        </Card>
      </div>
    </section>
  );
}
