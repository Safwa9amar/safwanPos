"use client";

import { useMemo, useState } from "react";
import { HandHeart } from "lucide-react";

import { getZakat } from "@/app/zakat/actions";
import { NotSavedYet, SavedDataNote } from "@/components/offline/saved-data-note";
import { Skeleton } from "@/components/ui/skeleton";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { ZAKAT_KEY } from "@/lib/offline/reports-keys";
import { SnapshotFetchError, ensureOk } from "@/lib/offline/snapshots";
import type { ZakatAssessment, ZakatOverview } from "@/lib/blink/types/zakat";
import { ZakatStatusCard } from "./zakat-status-card";
import { ZakatCalculator } from "./zakat-calculator";
import { ZakatHistory } from "./zakat-history";
import { ZakatPaymentDialog } from "./zakat-payment-dialog";
import { ZakatSettingsDialog } from "./zakat-settings-dialog";

/** The year being worked on: the one at the current zakat date, else the latest. */
function pickCurrent(data: ZakatOverview): ZakatAssessment | null {
  const sorted = [...data.assessments].sort((a, b) => b.hawl_date.localeCompare(a.hawl_date));
  return sorted.find((a) => a.hawl_date === data.settings.hawl_date) ?? sorted[0] ?? null;
}

/** The overview is the `reports.zakat` saved copy; every write is applied to it at once (and sent now, or later when offline). */
export function ZakatPageClient() {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payFor, setPayFor] = useState<ZakatAssessment | null>(null);

  const snap = useSnapshot<ZakatOverview>(ZAKAT_KEY, async () => {
    const res = ensureOk(await getZakat());
    if (!res.data) throw new SnapshotFetchError("Failed to load zakat.");
    return res.data;
  }, { minRole: "admin" });
  const data = snap.data;
  const current = useMemo(() => (data ? pickCurrent(data) : null), [data]);
  // A write patches / refreshes the saved overview itself: nothing to reload here (this used to be `router.refresh()`).
  const refresh = () => undefined;

  if (!data) {
    if (snap.loading) return <div className="mx-auto w-full max-w-5xl space-y-4 p-4 md:p-6"><Skeleton className="h-40 w-full rounded-2xl" /><Skeleton className="h-72 w-full rounded-2xl" /></div>;
    return (
      <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
        {snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <div className="p-4">{t("reports.zakat.error", { error: snap.error ?? "" })}</div>}
      </div>
    );
  }

  const give = (assessment: ZakatAssessment | null) => {
    setPayFor(assessment);
    setPayOpen(true);
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <HandHeart className="h-6 w-6" />
          {t("zakat.title")}
        </h1>
        <p className="text-muted-foreground">{t("zakat.description")}</p>
      </div>

      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />

      <ZakatStatusCard
        data={data}
        current={current}
        onGive={() => give(current)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSaved={refresh}
      />

      <ZakatCalculator
        // Remount with fresh prefills when the settings or live figures change.
        key={JSON.stringify([data.settings, data.figures])}
        data={data}
        current={current}
        onSaved={refresh}
      />

      <ZakatHistory data={data} onGive={give} onChanged={refresh} />

      <p className="text-center text-xs text-muted-foreground">{t("zakat.disclaimer")}</p>

      <ZakatSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={data.settings}
        defaults={data.defaults}
        onSaved={refresh}
      />
      <ZakatPaymentDialog
        // Remount so the amount re-prefills for the chosen year.
        key={`${payOpen}-${payFor?.id ?? "none"}`}
        open={payOpen}
        onOpenChange={setPayOpen}
        today={data.today}
        assessment={payFor}
        onSaved={refresh}
      />
    </div>
  );
}
