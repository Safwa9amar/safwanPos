"use client";

import { useState } from "react";
import { CalendarClock, HandHeart, Loader2, Settings2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useZakatWrites } from "@/hooks/use-zakat-writes";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import { formatGregorian, formatHijri, yearShare } from "@/lib/zakat";
import type { ZakatAssessment, ZakatOverview } from "@/lib/blink/types/zakat";

interface Props {
  data: ZakatOverview;
  current: ZakatAssessment | null;
  onGive: () => void;
  onOpenSettings: () => void;
  onSaved: () => void;
}

export function ZakatStatusCard({ data, current, onGive, onOpenSettings, onSaved }: Props) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const [date, setDate] = useState(data.today);
  const [saving, setSaving] = useState(false);
  const writes = useZakatWrites();

  const tag = toLocaleTag(language);
  const hawl = data.settings.hawl_date;

  const saveDate = async () => {
    if (!date) return;
    setSaving(true);
    const result = await writes.saveSettings({ hawl_date: date });
    setSaving(false);
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("zakat.saveFailed"), description: result.error });
      return;
    }
    toast({ title: t("zakat.settingsSaved"), description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
    onSaved();
  };

  if (!hawl) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5" />
            {t("zakat.pickDateTitle")}
          </CardTitle>
          <CardDescription>{t("zakat.pickDateHint")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="zakat-hawl">{t("zakat.hawlDate")}</Label>
            <Input id="zakat-hawl" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <Button onClick={saveDate} disabled={saving || !date}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("zakat.saveDate")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const due = current?.zakat_due ?? 0;
  const paid = current?.paid ?? 0;
  const remaining = Math.max(0, due - paid);
  const isDue = data.days_left !== null && data.days_left <= 0;
  const hijri = formatHijri(hawl, tag);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <CalendarClock className="h-5 w-5" />
            {t("zakat.nextDate")}
            {isDue ? (
              <Badge variant="destructive">{t("zakat.dueNow")}</Badge>
            ) : (
              data.days_left !== null && <Badge variant="secondary">{t("zakat.daysLeft", { count: data.days_left })}</Badge>
            )}
          </CardTitle>
          <CardDescription>
            <span className="block text-base font-medium text-foreground">{formatGregorian(hawl, tag)}</span>
            {hijri && <span className="block">{hijri}</span>}
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={onOpenSettings}>
          <Settings2 className="me-2 h-4 w-4" />
          {t("zakat.settings")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {current ? (
          <>
            <div className="grid grid-cols-3 gap-3 text-center sm:text-start">
              <Stat label={t("zakat.due")} value={formatCurrency(due)} />
              <Stat label={t("zakat.paid")} value={formatCurrency(paid)} />
              <Stat label={t("zakat.remaining")} value={formatCurrency(remaining)} strong />
            </div>
            <Progress value={yearShare(paid, due)} className="h-2" />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("zakat.noCalculationYet")}</p>
        )}
        <Button onClick={onGive}>
          <HandHeart className="me-2 h-4 w-4" />
          {t("zakat.give")}
        </Button>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={strong ? "break-words text-base font-bold sm:text-lg" : "break-words text-base font-semibold sm:text-lg"}>{value}</div>
    </div>
  );
}
