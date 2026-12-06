"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useZakatWrites } from "@/hooks/use-zakat-writes";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ZakatCalendar, ZakatDefaults, ZakatSettings, ZakatValuation } from "@/lib/blink/types/zakat";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ZakatSettings;
  defaults: ZakatDefaults;
  onSaved: () => void;
}

export function ZakatSettingsDialog({ open, onOpenChange, settings, defaults, onSaved }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const [hawl, setHawl] = useState(settings.hawl_date ?? "");
  const [calendar, setCalendar] = useState<ZakatCalendar>(settings.calendar);
  const [valuation, setValuation] = useState<ZakatValuation>(settings.valuation);
  // Empty = Blink's own figure.
  const [gold, setGold] = useState(settings.gold_price === null ? "" : String(settings.gold_price));
  const [receivables, setReceivables] = useState(settings.include_receivables);
  const [suppliers, setSuppliers] = useState(settings.deduct_supplier_debts);
  const [saving, setSaving] = useState(false);
  const writes = useZakatWrites();

  const submit = async () => {
    const goldNum = gold.trim() === "" ? null : Number(gold);
    if (goldNum !== null && (!Number.isFinite(goldNum) || goldNum <= 0)) {
      toast({ variant: "destructive", title: t("zakat.invalidGold") });
      return;
    }
    setSaving(true);
    const result = await writes.saveSettings({
      ...(hawl ? { hawl_date: hawl } : {}),
      calendar,
      valuation,
      gold_price: goldNum,
      include_receivables: receivables,
      deduct_supplier_debts: suppliers,
    });
    setSaving(false);
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("zakat.saveFailed"), description: result.error });
      return;
    }
    toast({ title: t("zakat.settingsSaved"), description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("zakat.settings")}</DialogTitle>
          <DialogDescription>{t("zakat.settingsDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="zs-hawl">{t("zakat.hawlDate")}</Label>
            <Input id="zs-hawl" type="date" value={hawl} onChange={(e) => setHawl(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("zakat.pickDateHint")}</p>
          </div>

          <div className="space-y-2">
            <Label>{t("zakat.calendar")}</Label>
            <Select value={calendar} onValueChange={(v) => setCalendar(v as ZakatCalendar)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="hijri">{t("zakat.calendarHijri")}</SelectItem>
                <SelectItem value="gregorian">{t("zakat.calendarGregorian")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("zakat.calendarHint")}</p>
          </div>

          <div className="space-y-2">
            <Label>{t("zakat.valuation")}</Label>
            <Select value={valuation} onValueChange={(v) => setValuation(v as ZakatValuation)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cost">{t("zakat.valuationCost")}</SelectItem>
                <SelectItem value="retail">{t("zakat.valuationRetail")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="zs-gold">{t("zakat.goldPrice")}</Label>
            <div className="flex gap-2">
              <Input
                id="zs-gold"
                type="number"
                min="0"
                step="1"
                inputMode="decimal"
                placeholder={String(defaults.gold_price)}
                value={gold}
                onChange={(e) => setGold(e.target.value)}
              />
              <Button type="button" variant="outline" onClick={() => setGold("")} disabled={gold === ""}>
                {t("zakat.resetGold")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {gold === ""
                ? t("zakat.goldUsingDefault", { price: formatCurrency(defaults.gold_price) })
                : t("zakat.goldCustom")}
            </p>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <Label htmlFor="zs-rec">{t("zakat.includeReceivables")}</Label>
              <p className="text-xs text-muted-foreground">{t("zakat.receivablesNote")}</p>
            </div>
            <Switch id="zs-rec" checked={receivables} onCheckedChange={setReceivables} />
          </div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <Label htmlFor="zs-sup">{t("zakat.deductSuppliers")}</Label>
              <p className="text-xs text-muted-foreground">{t("zakat.deductSuppliersNote")}</p>
            </div>
            <Switch id="zs-sup" checked={suppliers} onCheckedChange={setSuppliers} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t("pos.cancelButton")}
          </Button>
          <Button onClick={submit} disabled={saving}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("inventory.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
