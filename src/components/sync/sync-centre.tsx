"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, FileDown, Pencil, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getTills, renameTill, type TillRow } from "@/app/settings/sync/actions";
import { SyncPill } from "@/components/sync/sync-pill";
import { useInstallPrompt } from "@/components/sync/use-install-prompt";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useToast } from "@/hooks/use-toast";
import { apiCallReasonKey, canSeeApiCall, dismissApiCall, labelText, retryApiCall } from "@/lib/offline/api-call";
import { getMeta } from "@/lib/offline/db";
import { API_CALL_KIND } from "@/lib/offline/snapshot-types";
import type { OutboxOp, SyncDevice } from "@/lib/offline/types";
import { RescueUploadPanel } from "@/components/sync/rescue-upload-panel";
import { SoldTodayCard } from "@/components/sync/sold-today-card";
import { useCurrency } from "@/hooks/use-currency";
import { useRescue } from "@/hooks/use-rescue";
import { soldToday } from "@/lib/offline/local-today";
import { useActor, usePermission } from "@/hooks/use-permission";

const STATE_TONE: Record<OutboxOp["status"], string> = {
  pending: "text-amber-700",
  applied: "text-emerald-700",
  review: "text-sky-700",
  rejected: "text-red-600",
};

export function SyncCentre() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { state, db, syncNow, enqueue } = useSync();
  const { install } = useInstallPrompt();
  const { toast } = useToast();
  const debug = useSearchParams().get("debug") === "1";
  const canManage = usePermission("settings");
  const actor = useActor();

  const { formatCurrency } = useCurrency();
  const rescue = useRescue();
  // What this PC sold today, from its own sales (works offline); sales Blink refused are left out.
  const today = useLiveQuery(async () => {
    if (!db) return null;
    const refusedIds = new Set((await db.outbox.where("status").equals("rejected").primaryKeys()) as string[]);
    return soldToday(await db.sales.orderBy("saleDate").reverse().limit(500).toArray(), new Date(), { refusedIds });
  }, [db]);

  const ops = useLiveQuery(async () => (db ? db.outbox.orderBy("seq").reverse().limit(100).toArray() : []), [db]) ?? [];
  const device = useLiveQuery(async () => (db ? ((await getMeta<SyncDevice>(db, "device")) ?? null) : null), [db, state.lastSyncAt]) ?? null;

  const [retrying, setRetrying] = useState<string | null>(null);
  const [tills, setTills] = useState<TillRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    if (canManage && state.connectivity === "online") void getTills().then(setTills);
  }, [canManage, state.connectivity, state.lastSyncAt]);

  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" }) : t("sync.centre.never");

  const saveName = async (id: string) => {
    const res = await renameTill(id, name);
    if (!res.success) {
      toast({ variant: "destructive", title: t("sync.centre.rename_failed") });
      return;
    }
    setEditing(null);
    setTills(await getTills());
    syncNow();
  };

  const busy = state.phase !== "idle";
  const staffId = user?.staff?.id ?? null;
  const seeable = (op: OutboxOp) => canSeeApiCall(op, actor, staffId);

  /** The reason shown under a refused record: a friendly line for the codes we know, else the server's own text. */
  const reasonOf = (op: OutboxOp) => {
    // A call made by a higher role: its amounts and the server's wording stay with that role.
    if (!seeable(op)) return op.status === "rejected" ? t("sync.apiCall.hiddenRefused") : null;
    if (op.code === "till_unreadable") return t("sync.review.reason.till_unreadable");
    const key = op.kind === API_CALL_KIND ? apiCallReasonKey(op.code) : null;
    return key ? t(key) : op.error;
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("sync.centre.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sync.centre.subtitle")}</p>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-4 sm:p-6">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.status")}</span>
            <span className="w-fit"><SyncPill /></span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.last_sync")}</span>
            <span className="text-sm font-medium">{time(state.lastSyncAt)}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.this_till")}</span>
            <span className="text-sm font-medium">{device ? `${device.name} · ${t("sync.centre.till_number", { code: device.code })}` : "—"}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.waiting")}</span>
            <span className="text-sm font-medium tabular-nums">{state.pending}</span>
          </div>
          {state.problem && <p className="text-sm text-red-600 sm:col-span-4">{t(`sync.problem.${state.problem}`)}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-4">
            <Button onClick={syncNow} disabled={busy}>
              <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
              {busy ? t("sync.centre.syncing") : t("sync.centre.sync_now")}
            </Button>
            {install && (
              <Button variant="outline" onClick={() => void install()} title={t("sync.centre.install_hint")}>
                <Download className="h-4 w-4" aria-hidden />
                {t("sync.centre.install")}
              </Button>
            )}
            <Button variant="outline" onClick={() => void rescue.download()} disabled={rescue.rescuing || state.pending === 0} title={t("offline.rescue.download_hint")}>
              <FileDown className="h-4 w-4" aria-hidden />
              {t("offline.rescue.download")}
            </Button>
            {debug && (
              <Button variant="outline" onClick={() => void enqueue({ kind: "sync.ping", payload: { at: Date.now() } })}>
                {t("sync.centre.test_record")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {today && <SoldTodayCard totals={today} formatMoney={formatCurrency} />}

      {canManage && <RescueUploadPanel onPickFile={(f) => void rescue.upload(f)} progress={rescue.progress} errorReason={rescue.errorReason} totals={rescue.totals} />}

      {canManage && tills.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("sync.centre.tills")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col divide-y p-0">
            {tills.map((till) => (
              <div key={till.id} className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
                {editing === till.id ? (
                  <>
                    <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label={t("sync.centre.rename_title")} className="h-8 max-w-56" autoFocus />
                    <Button size="sm" onClick={() => void saveName(till.id)}>{t("sync.centre.save")}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t("sync.centre.cancel")}</Button>
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium">{till.name}</span>
                    <span className="text-xs text-muted-foreground">{t("sync.centre.till_number", { code: till.code })}</span>
                    <span className="ms-auto text-xs text-muted-foreground">{t("sync.centre.last_seen")}: {time(till.lastSeenAt)}</span>
                    <Button size="icon" variant="ghost" aria-label={t("sync.centre.rename")} onClick={() => { setEditing(till.id); setName(till.name); }}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("sync.centre.queue")}</CardTitle>
          {ops.length === 0 && <CardDescription>{t("sync.centre.queue_empty")}</CardDescription>}
        </CardHeader>
        {ops.length > 0 && (
          <CardContent className="p-0">
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 text-start font-medium sm:px-6">{t("sync.centre.col_time")}</th>
                  <th className="px-4 py-2 text-start font-medium">{t("sync.centre.col_kind")}</th>
                  <th className="px-4 py-2 text-start font-medium sm:px-6">{t("sync.centre.col_state")}</th>
                </tr>
              </thead>
              <tbody>
                {ops.map((op) => (
                  <tr key={op.opId} className="border-b last:border-0">
                    <td className="px-4 py-2 tabular-nums sm:px-6">{time(op.occurredAt)}</td>
                    <td className="px-4 py-2">{op.kind === API_CALL_KIND ? <bdi>{seeable(op) ? labelText(op.label, t as never, t("sync.kind.api.call")) : t("sync.apiCall.hidden")}</bdi> : t(`sync.kind.${op.kind}`, { defaultValue: op.kind })}</td>
                    <td className={`px-4 py-2 sm:px-6 ${STATE_TONE[op.status]}`}>
                      {t(`sync.state.${op.status}`)}
                      {op.error || !seeable(op) ? <span className="block text-xs text-muted-foreground"><bdi>{reasonOf(op)}</bdi></span> : null}
                      {op.kind === API_CALL_KIND && op.status === "rejected" && db && seeable(op) ? (
                        <span className="mt-1 flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={retrying === op.opId}
                            onClick={() => {
                              setRetrying(op.opId);
                              void retryApiCall(db, op.opId)
                                .then(syncNow)
                                .catch(() => undefined)
                                .finally(() => setRetrying(null));
                            }}
                          >
                            {t("sync.apiCall.retry")}
                          </Button>
                          <Button size="sm" variant="outline" disabled={retrying === op.opId} onClick={() => void dismissApiCall(db, op.opId)}>{t("sync.apiCall.dismiss")}</Button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
