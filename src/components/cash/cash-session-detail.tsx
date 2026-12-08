"use client";

import { Loader2 } from "lucide-react";

import { CashReport, fallbackSummary } from "@/components/cash/cash-report";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { CashSessionRow } from "@/lib/cash-session";
import { cashSessionKey, loadCashSession, type CashSessionDetail } from "@/lib/offline/cash-loaders";

/** One session of the history: its breakdown, movements and a reprint. The movements come from a saved copy when offline. */
export function CashSessionDetailDialog({ row, onClose, tillName }: { row: CashSessionRow | null; onClose: () => void; tillName: string }) {
  const { t } = useTranslation();
  const id = row?.id ?? null;
  const detail = useSnapshot<CashSessionDetail>(id ? cashSessionKey(id) : null, () => loadCashSession(id as string), { minRole: "perm:cash_history" });
  // The list row already carries the session itself, so something shows while the movements load.
  const session = detail.data?.session ?? row;
  const movements = detail.data?.movements ?? [];

  return (
    <Dialog open={row !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <div className="flex max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] flex-col">
          <DialogHeader className="px-5 pb-3 pt-5 text-start sm:px-6">
            <DialogTitle>{t("cash.history.detailTitle")}</DialogTitle>
            <DialogDescription>{tillName}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 sm:px-6">
            <SavedDataNote savedAt={detail.savedAt} fromCache={detail.fromCache} />
            {session ? (
              <CashReport
                session={session}
                summary={session.summary ?? fallbackSummary(session, movements)}
                movements={movements}
                till={{ code: session.device_code ?? null, name: session.device_name ?? null }}
                actions={<Button type="button" variant="ghost" onClick={onClose}>{t("cash.history.close")}</Button>}
              />
            ) : null}
            {detail.loading && !detail.data && (
              <div className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
            )}
            {detail.error && !detail.data && (
              <Alert variant="destructive"><AlertDescription>{detail.error}</AlertDescription></Alert>
            )}
            {detail.notSaved && !detail.data && <NotSavedYet onRetry={() => void detail.refresh()} />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
