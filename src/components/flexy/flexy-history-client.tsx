"use client";

import { Eye, Loader2, Printer, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import { getFlexyOverview, listFlexyOrders, refreshFlexyOrder, revealFlexyKey, type FlexyOverview } from "@/app/flexy/actions";
import { LoadError, PageHeader, useDateFormat } from "@/components/blink-cash/shared";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintFlexy } from "@/hooks/use-print-flexy";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyKind, FlexyOrder, FlexyStatus } from "@/lib/blink/types/flexy";
import { formatLocalNumber, groupKey, isOpenStatus } from "@/lib/flexy";
import { FLEXY_OVERVIEW_KEY, FLEXY_TILL_ROLES, flexyOrdersKey, flexyRangeBounds, type FlexyRange } from "@/lib/offline/services";
import { ensureOk, readSnapshotView } from "@/lib/offline/snapshots";

import { CopyButton, ErrorNote, Ltr, StatusBadge } from "./shared";
import { useActor, usePermission } from "@/hooks/use-permission";

type Range = FlexyRange;

const STATUSES: (FlexyStatus | "")[] = ["", "pending", "sent", "refunded", "unknown"];

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <Ltr className={`mt-1 block text-2xl font-extrabold tabular-nums ${tone ?? ""}`}>{value}</Ltr>
    </Card>
  );
}

/**
 * Flexy history. Page 1 of each view you have opened is saved on this PC (one snapshot per range / kind / status, the day in the key for
 * "today" and "week"); more pages, refreshing an order and revealing a card key are online only. A revealed key lives in this screen's
 * memory only: it is never saved.
 */
export function FlexyHistoryClient() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { user } = useAuth();
  const canManage = usePermission("sale_cancel");
  const actor = useActor();
  const online = useServicesOnline();
  const { db } = useSync();
  const date = useDateFormat();
  const print = usePrintFlexy();

  const [range, setRange] = useState<Range>("today");
  const [status, setStatus] = useState<FlexyStatus | "">("");
  const [kind, setKind] = useState<FlexyKind | "">("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, { key: string; serial: string | null }>>({});
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [patched, setPatched] = useState<Record<string, FlexyOrder>>({});
  // Pages after the first: fetched on demand, online only, never stored. Tied to the view they were loaded for.
  const [extra, setExtra] = useState<{ view: string; orders: FlexyOrder[]; page: number; total: number } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const filter = useMemo(() => ({ status, kind, ...flexyRangeBounds(range) }), [status, kind, range]);
  const viewKey = flexyOrdersKey({ range, kind, status });
  const snap = useSnapshot(viewKey, async () => ensureOk(await listFlexyOrders({ ...filter, page: 1 })).data, { minRole: FLEXY_TILL_ROLES });
  const data = snap.data;
  const more = extra && extra.view === viewKey ? extra : null;
  const orders = useMemo(() => [...(data?.orders ?? []), ...(more?.orders ?? [])].map((o) => patched[o.id] ?? o), [data, more, patched]);
  const loading = snap.loading;
  const error = snap.error && !data ? snap.error : null;

  const loadMore = async () => {
    setLoadingMore(true);
    setMoreError(null);
    const page = (more?.page ?? 1) + 1;
    const r = await listFlexyOrders({ ...filter, page });
    setLoadingMore(false);
    if (!r.ok) return setMoreError(r.error);
    setExtra({ view: viewKey, orders: [...(more?.orders ?? []), ...r.data.orders], page, total: r.data.total });
  };

  const refresh = async (id: string) => {
    setBusyId(id);
    setRowError(null);
    const r = await refreshFlexyOrder(id);
    setBusyId(null);
    if (r.ok) {
      setPatched((m) => ({ ...m, [id]: r.data }));
      void snap.refresh(); // the totals moved
    } else setRowError({ id, message: r.error });
  };

  const reveal = async (id: string) => {
    setBusyId(id);
    setRowError(null);
    const r = await revealFlexyKey(id);
    setBusyId(null);
    if (r.ok) setRevealed((m) => ({ ...m, [id]: { key: r.data.voucher_key, serial: r.data.voucher_serial } }));
    else setRowError({ id, message: r.error });
  };

  const printOrder = async (o: FlexyOrder) => {
    const key = revealed[o.id]?.key ?? o.voucher_key;
    // Redeem instructions live in the catalog, not on the order: use the copy saved on this PC, else ask (online).
    let overview: FlexyOverview | null = null;
    if (o.kind === "voucher") {
      const stored = db ? await readSnapshotView<FlexyOverview>(db, FLEXY_OVERVIEW_KEY, actor) : null;
      overview = stored?.data ?? null;
      if (!overview && online) {
        const live = await getFlexyOverview();
        overview = live.ok ? live.data : null;
      }
    }
    const category = overview?.catalog.voucher_categories.find((c) => c.name === o.voucher_category);
    await print({ ...o, voucher_key: key ?? null }, { redeem: category ? { link: category.redeem_link, instructions: category.redeem_instructions } : null });
  };

  const totals = data?.totals;
  const total = more?.total ?? data?.total ?? 0;
  const hasMore = data ? orders.length < total : false;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
      <PageHeader title={t("flexy.history.title")} backHref="/flexy" backLabel={t("flexy.title")} />
      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />
      {/* Open (pending) orders look pending forever offline: the date says how old the picture is. */}
      <AsOfNote savedAt={snap.savedAt} fromCache={snap.fromCache} kind="status" />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("flexy.history.count")} value={String(totals?.count ?? 0)} />
        <Stat label={t("flexy.history.sold")} value={formatCurrency(totals?.sold ?? 0)} />
        <Stat label={t("flexy.history.cost")} value={formatCurrency(totals?.cost ?? 0)} />
        <Stat label={t("flexy.history.profit")} value={formatCurrency(totals?.profit ?? 0)} tone="text-success" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["today", "week", "all"] as Range[]).map((r) => (
          <Button key={r} size="sm" variant={range === r ? "default" : "outline"} onClick={() => setRange(r)}>
            {t(`flexy.history.range.${r}` as never)}
          </Button>
        ))}
        <span className="mx-1 h-6 w-px bg-border" aria-hidden />
        {(["", "topup", "voucher"] as (FlexyKind | "")[]).map((k) => (
          <Button key={k || "all"} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>
            {k ? t(`flexy.history.kind.${k}` as never) : t("flexy.history.all")}
          </Button>
        ))}
        <span className="mx-1 h-6 w-px bg-border" aria-hidden />
        {STATUSES.map((s) => (
          <Button key={s || "any"} size="sm" variant={status === s ? "default" : "outline"} onClick={() => setStatus(s)}>
            {s ? t(`flexy.status.${s}` as never) : t("flexy.history.all")}
          </Button>
        ))}
      </div>

      {snap.notSaved ? (
        <div className="space-y-2">
          <NotSavedYet onRetry={() => void snap.refresh()} />
          <p className="text-center text-sm text-muted-foreground">{t("services.flexy.historyFiltersNote")}</p>
        </div>
      ) : error ? (
        <LoadError message={error} retryLabel={t("flexy.retry")} onRetry={() => void snap.refresh()} />
      ) : orders.length === 0 && !loading ? (
        <p className="empty-text py-10 text-center text-muted-foreground">{t("flexy.history.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => {
            const shown = revealed[o.id];
            return (
              <li key={o.id}>
                <Card className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {o.kind === "topup" ? (
                          <>
                            {o.operator?.toUpperCase()} <Ltr className="tabular-nums">{formatLocalNumber(o.phone ?? "")}</Ltr>
                          </>
                        ) : (
                          o.voucher_name
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">{date(o.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Ltr className="text-lg font-bold tabular-nums">{formatCurrency(o.face_value)}</Ltr>
                      <StatusBadge status={o.status} />
                    </div>
                  </div>

                  {o.kind === "voucher" && o.status === "sent" && (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="text-muted-foreground">{t("flexy.cards.key")}</span>
                      <Ltr className="font-mono font-bold">{shown ? groupKey(shown.key) : (o.voucher_key_masked ?? "••••")}</Ltr>
                      {shown && <CopyButton value={shown.key} label={t("flexy.cards.copyKey")} />}
                      {canManage && !shown && (
                        <OnlineAction messageKey="services.needs.revealKey">
                          <Button size="sm" variant="outline" disabled={busyId === o.id} onClick={() => void reveal(o.id)}>
                            {busyId === o.id ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Eye className="me-1.5 h-4 w-4" aria-hidden />}
                            {t("flexy.history.reveal")}
                          </Button>
                        </OnlineAction>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {t("flexy.summary.youPay")} <Ltr className="tabular-nums">{formatCurrency(o.price)}</Ltr> · {t("flexy.summary.profit")}{" "}
                      <Ltr className="tabular-nums">{formatCurrency(o.profit)}</Ltr>
                    </span>
                    <span className="flex gap-2">
                      {canManage && isOpenStatus(o.status) && (
                        <OnlineAction messageKey="services.needs.refreshOrder">
                          <Button size="sm" variant="outline" disabled={busyId === o.id} onClick={() => void refresh(o.id)}>
                            {busyId === o.id ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="me-1.5 h-4 w-4" aria-hidden />}
                            {t("flexy.history.refresh")}
                          </Button>
                        </OnlineAction>
                      )}
                      {o.status === "sent" && (o.kind === "topup" || shown) && (
                        <Button size="sm" variant="outline" onClick={() => void printOrder(o)}>
                          <Printer className="me-1.5 h-4 w-4" aria-hidden />
                          {t("flexy.print.action")}
                        </Button>
                      )}
                    </span>
                  </div>
                  {o.status === "refunded" && <p className="text-xs text-muted-foreground">{t("flexy.history.refundedNote")}</p>}
                  {rowError?.id === o.id && <ErrorNote message={rowError.message} />}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {(loading || loadingMore) && <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" aria-hidden />}
      {moreError && <p className="text-center text-sm text-destructive">{moreError}</p>}
      {hasMore && !loading && !loadingMore && (
        <OnlineAction messageKey="services.flexy.moreNeedsInternet">
          <Button variant="outline" className="mx-auto flex" onClick={() => void loadMore()}>
            {t("flexy.history.more")}
          </Button>
        </OnlineAction>
      )}
    </div>
  );
}
