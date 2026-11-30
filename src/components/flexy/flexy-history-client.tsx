"use client";

import { Eye, Loader2, Printer, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { getFlexyOverview, listFlexyOrders, refreshFlexyOrder, revealFlexyKey } from "@/app/flexy/actions";
import { LoadError, PageHeader, useDateFormat } from "@/components/blink-cash/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintFlexy } from "@/hooks/use-print-flexy";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyKind, FlexyOrder, FlexyOrdersPage, FlexyStatus } from "@/lib/blink/types/flexy";
import { formatLocalNumber, groupKey, isOpenStatus } from "@/lib/flexy";

import { CopyButton, ErrorNote, Ltr, StatusBadge } from "./shared";

type Range = "today" | "week" | "all";

/** Local-day bounds as ISO strings (the server filters on created_at). */
function rangeBounds(r: Range, now = new Date()): { from?: string; to?: string } {
  if (r === "all") return {};
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (r === "week") start.setDate(start.getDate() - 6);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

const STATUSES: (FlexyStatus | "")[] = ["", "pending", "sent", "refunded", "unknown"];

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <Ltr className={`mt-1 block text-2xl font-extrabold tabular-nums ${tone ?? ""}`}>{value}</Ltr>
    </Card>
  );
}

export function FlexyHistoryClient({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const date = useDateFormat();
  const print = usePrintFlexy();

  const [range, setRange] = useState<Range>("today");
  const [status, setStatus] = useState<FlexyStatus | "">("");
  const [kind, setKind] = useState<FlexyKind | "">("");
  const [data, setData] = useState<FlexyOrdersPage | null>(null);
  const [orders, setOrders] = useState<FlexyOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, { key: string; serial: string | null }>>({});
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);

  const filter = useMemo(() => ({ status, kind, ...rangeBounds(range) }), [status, kind, range]);

  const load = useCallback(
    async (page: number) => {
      setLoading(true);
      const r = await listFlexyOrders({ ...filter, page });
      setLoading(false);
      if (!r.ok) return setError(r.error);
      setError(null);
      setData(r.data);
      setOrders((prev) => (page === 1 ? r.data.orders : [...prev, ...r.data.orders]));
    },
    [filter]
  );
  useEffect(() => {
    void load(1);
  }, [load]);

  const replace = (o: FlexyOrder) => setOrders((prev) => prev.map((x) => (x.id === o.id ? o : x)));

  const refresh = async (id: string) => {
    setBusyId(id);
    setRowError(null);
    const r = await refreshFlexyOrder(id);
    setBusyId(null);
    if (r.ok) {
      replace(r.data);
      void load(1); // the totals moved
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
    // Redeem instructions live in the catalog, not on the order.
    const overview = o.kind === "voucher" ? await getFlexyOverview() : null;
    const category = overview?.ok ? overview.data.catalog.voucher_categories.find((c) => c.name === o.voucher_category) : undefined;
    await print({ ...o, voucher_key: key ?? null }, { redeem: category ? { link: category.redeem_link, instructions: category.redeem_instructions } : null });
  };

  const totals = data?.totals;
  const hasMore = data ? orders.length < data.total : false;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
      <PageHeader title={t("flexy.history.title")} backHref="/flexy" backLabel={t("flexy.title")} />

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

      {error ? (
        <LoadError message={error} retryLabel={t("flexy.retry")} onRetry={() => void load(1)} />
      ) : orders.length === 0 && !loading ? (
        <p className="py-10 text-center text-muted-foreground">{t("flexy.history.empty")}</p>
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
                        <Button size="sm" variant="outline" disabled={busyId === o.id} onClick={() => void reveal(o.id)}>
                          {busyId === o.id ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Eye className="me-1.5 h-4 w-4" aria-hidden />}
                          {t("flexy.history.reveal")}
                        </Button>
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
                        <Button size="sm" variant="outline" disabled={busyId === o.id} onClick={() => void refresh(o.id)}>
                          {busyId === o.id ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="me-1.5 h-4 w-4" aria-hidden />}
                          {t("flexy.history.refresh")}
                        </Button>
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

      {loading && <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" aria-hidden />}
      {hasMore && !loading && (
        <Button variant="outline" className="mx-auto flex" onClick={() => void load((data?.page ?? 1) + 1)}>
          {t("flexy.history.more")}
        </Button>
      )}
    </div>
  );
}
