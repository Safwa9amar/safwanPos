"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { HandHeart } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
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

export function ZakatPageClient({ data }: { data: ZakatOverview }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payFor, setPayFor] = useState<ZakatAssessment | null>(null);

  const current = useMemo(() => pickCurrent(data), [data]);
  const refresh = () => router.refresh();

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
