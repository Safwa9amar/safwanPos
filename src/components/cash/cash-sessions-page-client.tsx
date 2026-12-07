"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, Loader2, Wallet } from "lucide-react";

import { CashSessionDetailDialog } from "@/components/cash/cash-session-detail";
import { DifferenceText, MoneyText } from "@/components/cash/cash-parts";
import { whenText } from "@/components/cash/cash-report";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSync } from "@/context/sync-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { differenceTone, type CashSessionRow } from "@/lib/cash-session";
import { CASH_SESSIONS_KEY, cashSessionKey, loadCashSession, loadCashSessions } from "@/lib/offline/cash-loaders";
import { getDeviceId } from "@/lib/offline/db";
import { cn } from "@/lib/utils";

type Filter = "all" | "difference" | "open";
const FILTERS: Filter[] = ["all", "difference", "open"];

const hasDifference = (s: CashSessionRow): boolean => !!s.closed_at && differenceTone(s.difference ?? 0) !== "ok";

/** `/cash-sessions`: the drawer history of the store (owner and manager). Reads a saved copy, so it opens with no internet. */
export function CashSessionsPageClient() {
  const { t, language } = useTranslation();
  const { db } = useSync();
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<CashSessionRow | null>(null);
  const myDevice = useLiveQuery(async () => (db ? await getDeviceId(db) : null), [db]);

  const sessions = useSnapshot<CashSessionRow[]>(CASH_SESSIONS_KEY, loadCashSessions, {
    minRole: "admin",
    // The movements of the newest sessions are saved too, so a detail opens offline.
    prefetch: (rows) => rows.slice(0, 40).map((r) => ({ key: cashSessionKey(r.id), load: () => loadCashSession(r.id) })),
  });
  const rows = useMemo(() => sessions.data ?? [], [sessions.data]);

  const counts = useMemo(() => ({ all: rows.length, difference: rows.filter(hasDifference).length, open: rows.filter((r) => !r.closed_at).length }), [rows]);
  const shown = rows.filter((r) => (filter === "difference" ? hasDifference(r) : filter === "open" ? !r.closed_at : true));

  const tillName = (r: CashSessionRow): string => {
    if (r.device_name || r.device_code != null) return [r.device_code != null ? `#${r.device_code}` : null, r.device_name].filter(Boolean).join(" ");
    return r.device_id && r.device_id === myDevice ? t("cash.history.thisTill") : t("cash.history.otherTill");
  };

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div>
        <h1 className="font-headline text-2xl font-extrabold">{t("cash.history.title")}</h1>
        <p className="text-muted-foreground">{t("cash.history.subtitle")}</p>
      </div>

      <SavedDataNote savedAt={sessions.savedAt} fromCache={sessions.fromCache} />

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted", filter === f && "border-foreground bg-foreground text-background hover:bg-foreground")}
          >
            {t(`cash.history.filter.${f}`)} <span className="ms-1 opacity-70 tabular-nums">{counts[f]}</span>
          </button>
        ))}
      </div>

      {sessions.loading && !sessions.data ? (
        <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : sessions.data ? (
        shown.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center text-muted-foreground">
            <Wallet className="h-8 w-8" aria-hidden />
            <p>{t(rows.length === 0 ? "cash.history.empty" : "cash.history.emptyFilter")}</p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setSelected(r)} className="flex w-full items-center gap-3 rounded-2xl border bg-card p-4 text-start transition-colors hover:bg-muted/50">
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate font-semibold"><bdi>{tillName(r)}</bdi></p>
                      <p className="text-xs text-muted-foreground">
                        <bdi dir="ltr">{whenText(r.opened_at, language)}</bdi>
                        {" → "}
                        {r.closed_at ? <bdi dir="ltr">{whenText(r.closed_at, language)}</bdi> : <span className="font-semibold text-emerald-700 dark:text-emerald-400">{t("cash.history.stillOpen")}</span>}
                      </p>
                      {(r.closed_by_name || r.opened_by_name) && <p className="truncate text-xs text-muted-foreground"><bdi>{r.closed_by_name || r.opened_by_name}</bdi></p>}
                    </div>
                    <Figure label={t("cash.row.expected")} value={r.closed_at ? r.expected_cash : null} />
                    <Figure label={t("cash.row.counted")} value={r.closed_at ? r.counted_cash : null} />
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{t("cash.row.difference")}</p>
                      {r.closed_at && r.difference != null ? <DifferenceText difference={r.difference} /> : <span className="text-muted-foreground">-</span>}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : sessions.error ? (
        <Alert variant="destructive"><AlertDescription>{sessions.error || t("errors.unknown")}</AlertDescription></Alert>
      ) : (
        <NotSavedYet onRetry={() => void sessions.refresh()} />
      )}

      <CashSessionDetailDialog row={selected} onClose={() => setSelected(null)} tillName={selected ? tillName(selected) : ""} />
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      {value != null ? <MoneyText value={value} className="font-semibold" /> : <span className="text-muted-foreground">-</span>}
    </div>
  );
}
