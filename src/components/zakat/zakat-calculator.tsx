"use client";

import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { useZakatWrites } from "@/hooks/use-zakat-writes";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { roundMoney } from "@/lib/money";
import { computeZakat, rateFor } from "@/lib/zakat";
import type { ZakatAssessment, ZakatOverview } from "@/lib/blink/types/zakat";

const amount = z.coerce.number({ invalid_type_error: "Invalid" }).min(0);
const CalcSchema = z.object({
  inventory: amount,
  cash: amount,
  wallet: amount,
  receivables: amount,
  otherAssets: amount,
  supplierDebts: amount,
  otherDebts: amount,
  goldPrice: z.coerce.number().positive(),
  note: z.string().max(500).optional(),
});
type CalcValues = z.infer<typeof CalcSchema>;

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : 0;
};

interface Props {
  data: ZakatOverview;
  current: ZakatAssessment | null;
  onSaved: () => void;
}

export function ZakatCalculator({ data, current, onSaved }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { formatCurrency } = useCurrency();
  const [saving, setSaving] = useState(false);
  const writes = useZakatWrites();

  const { settings, defaults, figures } = data;
  const hawl = settings.hawl_date ?? data.today;
  // Reopening the year that is already saved: start from its manual figures.
  const saved = current && current.hawl_date === hawl ? current : null;

  const autoInventory = settings.valuation === "cost" ? figures.inventory_cost : figures.inventory_retail;
  const autoReceivables = settings.include_receivables ? figures.receivables : 0;
  const autoSupplierDebts = settings.deduct_supplier_debts ? figures.supplier_debts : 0;
  const goldDefault = settings.gold_price ?? defaults.gold_price;

  const form = useForm<CalcValues>({
    resolver: zodResolver(CalcSchema),
    defaultValues: {
      inventory: autoInventory,
      cash: saved?.cash ?? 0,
      wallet: figures.wallet,
      receivables: autoReceivables,
      otherAssets: saved?.other_assets ?? 0,
      supplierDebts: autoSupplierDebts,
      otherDebts: saved ? roundMoney(Math.max(0, saved.debts - autoSupplierDebts)) : 0,
      goldPrice: goldDefault,
      note: saved?.note ?? "",
    },
  });
  const { register, handleSubmit, control, formState } = form;
  const v = useWatch({ control });

  const rate = rateFor(settings.calendar, defaults.rates);
  const calc = computeZakat({
    inventory: n(v.inventory),
    cash: n(v.cash),
    wallet: n(v.wallet),
    receivables: n(v.receivables),
    otherAssets: n(v.otherAssets),
    debts: n(v.supplierDebts) + n(v.otherDebts),
    goldPrice: n(v.goldPrice),
    nisabGrams: defaults.nisab_grams,
    rate,
  });

  const onSubmit = async (values: CalcValues) => {
    setSaving(true);
    const result = await writes.saveAssessment({
      hawl_date: hawl,
      calendar: settings.calendar,
      valuation: settings.valuation,
      inventory_value: values.inventory,
      cash: values.cash,
      wallet: values.wallet,
      receivables: values.receivables,
      other_assets: values.otherAssets,
      debts: roundMoney(values.supplierDebts + values.otherDebts),
      gold_price: values.goldPrice,
      ...(values.note?.trim() ? { note: values.note.trim() } : {}),
    }, data);
    setSaving(false);
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("zakat.saveFailed"), description: result.error });
      return;
    }
    toast({ title: t("zakat.calculationSaved"), description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
    onSaved();
  };

  const field = (name: keyof CalcValues, label: string, opts?: { hint?: ReactNode; note?: ReactNode }) => (
    <div className="space-y-1.5">
      <Label htmlFor={`zc-${name}`}>{label}</Label>
      <Input id={`zc-${name}`} type="number" min="0" step="0.01" inputMode="decimal" {...register(name)} />
      {formState.errors[name] && <p className="text-sm text-destructive">{t("zakat.invalidAmount")}</p>}
      {opts?.hint && <p className="text-xs text-primary">{opts.hint}</p>}
      {opts?.note && <p className="text-xs text-muted-foreground">{opts.note}</p>}
    </div>
  );

  const fromStore = t("zakat.fromYourStore");

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("zakat.calcTitle")}</CardTitle>
        <CardDescription>{t("zakat.calcDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">{t("zakat.assets")}</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                {field("inventory", t("zakat.tradeStock"), {
                  hint: `${fromStore} · ${t(settings.valuation === "cost" ? "zakat.atCost" : "zakat.atRetail")}`,
                  note: t("zakat.productsInStock", { count: figures.products_in_stock }),
                })}
                {figures.products_missing_cost > 0 && (
                  <Alert>
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      {t("zakat.missingCost", { count: figures.products_missing_cost })}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
              {field("cash", t("zakat.cash"), { note: t("zakat.cashNote") })}
              {field("wallet", t("zakat.wallet"), { hint: fromStore, note: t("zakat.walletNote") })}
              {field("receivables", t("zakat.receivables"), {
                hint: settings.include_receivables
                  ? `${fromStore} · ${t("zakat.customersOwing", { count: figures.customers_owing })}`
                  : undefined,
                note: t("zakat.receivablesCalcNote"),
              })}
              {field("otherAssets", t("zakat.otherAssets"), { note: t("zakat.otherAssetsNote") })}
            </div>
            <p className="text-xs text-muted-foreground">{t("zakat.equipmentNote")}</p>
          </div>

          <Separator />

          <div className="space-y-4">
            <h3 className="text-sm font-semibold">{t("zakat.minus")}</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {field("supplierDebts", t("zakat.supplierDebts"), {
                hint: settings.deduct_supplier_debts
                  ? `${fromStore} · ${t("zakat.suppliersOwed", { count: figures.suppliers_owed })}`
                  : undefined,
              })}
              {field("otherDebts", t("zakat.otherDebts"), { note: t("zakat.otherDebtsNote") })}
            </div>
          </div>

          <Separator />

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{t("zakat.nisab")}</h3>
            <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-2">
              {field("goldPrice", t("zakat.goldPrice"))}
              <p className="pb-2 text-sm">
                {formatCurrency(n(v.goldPrice))} × {defaults.nisab_grams} g ={" "}
                <span className="font-semibold">{formatCurrency(calc.nisab)}</span>
              </p>
            </div>
            <p className="text-xs text-muted-foreground">{defaults.gold_price_source}</p>
          </div>

          <div className="space-y-4 rounded-lg border bg-muted/40 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Row label={t("zakat.totalZakatable")} value={formatCurrency(calc.zakatable)} />
              <Row label={t("zakat.netWealth")} value={formatCurrency(calc.net)} />
              <Row
                label={t("zakat.nisabReached")}
                value={
                  calc.reached ? (
                    <span className="inline-flex items-center gap-1 text-primary">
                      <CheckCircle2 className="h-4 w-4" />
                      {t("zakat.yes")}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <XCircle className="h-4 w-4" />
                      {t("zakat.no")}
                    </span>
                  )
                }
              />
              <Row label={t("zakat.rate")} value={`${+(rate * 100).toFixed(3)} %`} />
            </div>
            <Separator />
            <div className="text-center">
              <div className="text-sm text-muted-foreground">{t("zakat.zakatDue")}</div>
              <div className="text-3xl font-bold tracking-tight">{formatCurrency(calc.due)}</div>
              {!calc.reached && <p className="mt-1 text-xs text-muted-foreground">{t("zakat.belowNisab")}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="zc-note">{t("zakat.note")}</Label>
            <Textarea id="zc-note" rows={2} {...register("note")} />
          </div>

          <Button type="submit" disabled={saving} className="w-full sm:w-auto">
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("zakat.saveCalculation")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
