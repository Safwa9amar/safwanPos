"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { PoLine } from "@/lib/purchase-order/model";
import { PoLineRow } from "./po-line-row";

/** Right column (sticky): the lines, note, total, optional payment block, Clear / Save. */
export function PoOrderPanel({
  lines,
  totals,
  flashId,
  notes,
  onNotes,
  receiveNow,
  payment,
  saving,
  canSave,
  onQuantity,
  onCost,
  onRemove,
  onTouch,
  onClear,
  onSave,
}: {
  lines: PoLine[];
  totals: { total: number; units: number; count: number };
  flashId: string | null;
  notes: string;
  onNotes: (v: string) => void;
  receiveNow: boolean;
  payment: React.ReactNode;
  saving: boolean;
  canSave: boolean;
  onQuantity: (id: string, q: number) => void;
  onCost: (id: string, c: number) => void;
  onRemove: (id: string) => void;
  onTouch: (id: string) => void;
  onClear: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();

  return (
    <>
    <div className="rounded-2xl border bg-card lg:sticky lg:top-2">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <b>{t("po.order")}</b>
        <span className="text-sm text-muted-foreground">{t("po.new.order_count", { products: totals.count, units: totals.units })}</span>
      </div>
      <div className="lg:max-h-[430px] lg:overflow-auto">
        {lines.length === 0 ? (
          <p className="empty-text p-8 text-center text-sm text-muted-foreground">{t("po.new.order_empty")}</p>
        ) : (
          lines.map((l) => (
            <PoLineRow
              key={l.productId}
              line={l}
              flash={flashId === l.productId}
              onQuantity={(q) => onQuantity(l.productId, q)}
              onCost={(c) => onCost(l.productId, c)}
              onRemove={() => onRemove(l.productId)}
              onTouch={() => onTouch(l.productId)}
            />
          ))
        )}
      </div>
      <div className="space-y-3 p-4">
        <Textarea value={notes} onChange={(e) => onNotes(e.target.value)} rows={2} placeholder={t("po.new.note_placeholder")} aria-label={t("po.new.note_placeholder")} />
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground">{t("po.totalCost")}</span>
          <span className="text-2xl font-extrabold tabular-nums">{formatCurrency(totals.total)}</span>
        </div>
        {receiveNow && payment}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClear} disabled={saving || lines.length === 0}>{t("po.new.clear")}</Button>
          <Button type="button" className="flex-1" onClick={onSave} disabled={!canSave || saving}>
            {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {receiveNow ? t("po.new.save_receive") : t("po.saveOrder")}
          </Button>
        </div>
      </div>
    </div>
    {/* Phones: the order panel sits below the finder, so keep the total and Save one tap away. */}
    {lines.length > 0 && (
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t bg-background/95 p-3 shadow-lg backdrop-blur lg:hidden">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{t("po.totalCost")}</p>
          <p className="whitespace-nowrap text-lg font-extrabold tabular-nums">{formatCurrency(totals.total)}</p>
        </div>
        <Button type="button" className="h-11 flex-1" onClick={onSave} disabled={!canSave || saving}>
          {saving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
          {receiveNow ? t("po.new.save_receive") : t("po.saveOrder")}
        </Button>
      </div>
    )}
    </>
  );
}
