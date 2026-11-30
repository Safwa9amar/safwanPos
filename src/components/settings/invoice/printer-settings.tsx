"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTranslation } from "@/hooks/use-translation";
import { PAPER_IDS, usePrintSettings, type PaperId, type PrintSettings } from "@/lib/print";

/** Per-device printer preferences (paper, copies, auto-print). Stored in localStorage. */
export function PrinterSettings() {
  const { t } = useTranslation();
  const { settings, update } = usePrintSettings();

  const toggle = (id: string, label: string, hint: string | null, key: "autoPrint" | "showLogo" | "showFooter") => (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-0.5">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={settings[key]} onCheckedChange={(v) => update({ [key]: v })} />
    </div>
  );

  return (
    <Card className="shadow-lg">
      <CardHeader>
        <CardTitle>{t("print.title")}</CardTitle>
        <CardDescription>{t("print.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="print-paper">{t("print.paperLabel")}</Label>
            <Select value={settings.paper} onValueChange={(v) => update({ paper: v as PaperId })}>
              <SelectTrigger id="print-paper">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAPER_IDS.map((id) => (
                  <SelectItem key={id} value={id}>
                    {t(`print.paper.${id}` as any)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">{t("print.paperHint")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="print-copies">{t("print.copies")}</Label>
            <Select value={String(settings.copies)} onValueChange={(v) => update({ copies: Number(v) as PrintSettings["copies"] })}>
              <SelectTrigger id="print-copies">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">{t("print.copiesHint")}</p>
          </div>
        </div>
        {toggle("print-auto", t("print.autoPrint"), t("print.autoPrintHint"), "autoPrint")}
        {toggle("print-logo", t("print.showLogo"), null, "showLogo")}
        {toggle("print-footer", t("print.showFooter"), t("print.showFooterHint"), "showFooter")}
      </CardContent>
    </Card>
  );
}
