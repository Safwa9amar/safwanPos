"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { reasonsFor, totals, type CountSession, type DiffRow } from "@/lib/stock-count";
import { cn } from "@/lib/utils";

export interface Failure {
  id: string;
  name: string;
  error: string;
}

interface Props {
  session: CountSession;
  rows: DiffRow[];
  update: (f: (s: CountSession) => CountSession) => void;
  applying: { done: number; total: number } | null;
  failures: Failure[];
  onBack: () => void;
  onApply: () => void;
  onSummary: () => void;
  onDone: () => void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Review: the differences against the stock NOW, a reason per line, then apply. */
export function ReviewStep({ session, rows, update, applying, failures, onBack, onApply, onSummary, onDone }: Props) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const sum = totals(rows);
  const busy = applying !== null;

  if (rows.length === 0 && failures.length === 0) {
    return (
      <div className="space-y-4 py-8 text-center">
        <p className="text-sm text-muted-foreground">{t("stockCount.noDifferences")}</p>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          <Button variant="outline" onClick={onBack}>
            {t("stockCount.backToCount")}
          </Button>
          <Button onClick={Object.keys(session.applied).length > 0 ? onSummary : onDone}>{Object.keys(session.applied).length > 0 ? t("stockCount.seeSummary") : t("stockCount.done")}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label={t("stockCount.differences")} value={String(rows.length)} />
        <Tile label={t("stockCount.surplus")} value={`+${sum.surplusUnits}`} sub={formatCurrency(sum.surplusValue)} tone="text-emerald-600 dark:text-emerald-400" />
        <Tile label={t("stockCount.shortage")} value={`-${sum.shortageUnits}`} sub={formatCurrency(sum.shortageValue)} tone="text-destructive" />
      </div>

      {failures.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <p className="font-medium text-destructive">{t("stockCount.failedTitle", { count: failures.length })}</p>
          <ul className="list-disc ps-5">
            {failures.map((f) => (
              <li key={f.id}>
                {f.name}: {f.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 rounded-lg border bg-card p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{r.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t("stockCount.counted")}: <span className="tabular-nums whitespace-nowrap">{r.counted}</span>
                  {" · "}
                  {t("stockCount.stockNow")}: <span className="tabular-nums whitespace-nowrap">{r.now}</span>
                </p>
                {r.changedSince && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{t("stockCount.changedSince", { expected: r.expected, now: r.now })}</p>
                )}
              </div>
              <div className="shrink-0 text-end">
                <p className={cn("text-sm font-semibold tabular-nums whitespace-nowrap", r.diff > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")} dir="ltr">
                  {signed(r.diff)}
                </p>
                <p className="text-xs tabular-nums whitespace-nowrap text-muted-foreground">{formatCurrency(Math.abs(r.value))}</p>
              </div>
            </div>
            <Select
              value={r.reason}
              disabled={busy}
              onValueChange={(v) => update((s) => ({ ...s, reasons: { ...s.reasons, [r.id]: v } }))}
            >
              <SelectTrigger aria-label={t("inventory.stock.reasonLabel")} className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reasonsFor(r.diff).map((x) => (
                  <SelectItem key={x} value={x}>
                    {t(`inventory.stock.sub.${x}` as never)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </li>
        ))}
      </ul>

      <div className="space-y-2">
        <Label htmlFor="count-note">{t("stockCount.note")}</Label>
        <Textarea id="count-note" rows={2} maxLength={300} value={session.note} disabled={busy} onChange={(e) => update((s) => ({ ...s, note: e.target.value }))} />
      </div>

      {busy && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("stockCount.applying", { done: applying.done, total: applying.total })}
        </p>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t bg-background/95 p-3 backdrop-blur sm:mx-0 sm:flex-row sm:justify-end sm:rounded-lg sm:border">
        <Button variant="outline" onClick={onBack} disabled={busy}>
          {t("stockCount.backToCount")}
        </Button>
        {failures.length > 0 && (
          <Button variant="outline" onClick={onSummary} disabled={busy}>
            {t("stockCount.seeSummary")}
          </Button>
        )}
        <Button onClick={onApply} disabled={busy || rows.length === 0}>
          {failures.length > 0 ? t("stockCount.retry", { count: rows.length }) : t("stockCount.apply", { count: rows.length })}
        </Button>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-xl font-semibold tabular-nums whitespace-nowrap", tone)} dir="ltr">
        {value}
      </p>
      {sub && <p className="text-xs tabular-nums whitespace-nowrap text-muted-foreground">{sub}</p>}
    </div>
  );
}
