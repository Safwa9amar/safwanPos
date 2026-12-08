"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, ArrowUpDown, Bell, Package, Receipt } from "lucide-react";
import type { FieldError, UseFormRegisterReturn } from "react-hook-form";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import type { ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { canHoldCosts } from "@/lib/offline/costs";
import { loadProductStock } from "@/lib/offline/inventory-data";
import { movementLabelKey } from "@/lib/inventory";
import { oversoldCount } from "@/lib/product-edit";
import { cn } from "@/lib/utils";
import { ProductStockTab } from "./product-stock-tab";
import { useActor } from "@/hooks/use-permission";

const LATEST = 5;

interface Props {
  product: ProductWithCategoryAndBarcodes;
  /** Stock after an adjustment made in this sheet. */
  stock: number;
  version: number;
  onAdjust: () => void;
  /** The low-stock alert field stays part of the product form. */
  minStockReg: UseFormRegisterReturn;
  minStockStep: string;
  minStockError?: FieldError;
}

/** The Stock tab: current stock, the low-stock alert, buy cost and the latest movements. */
export function ProductStockPanel({ product, stock, version, onAdjust, minStockReg, minStockStep, minStockError }: Props) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { db } = useSync();
  const { user } = useAuth();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
  const [fullLog, setFullLog] = useState(false);
  const data = useLiveQuery(async () => (db ? await loadProductStock(db, product.id, undefined, showCost) : undefined), [db, product.id, version, showCost]);

  const oversold = oversoldCount(stock, product.owed);
  const latest = data ? data.movements.slice(0, LATEST) : [];
  const card = "rounded-2xl border bg-card p-4";
  const title = "mb-3 flex items-center gap-2 text-sm font-extrabold";

  return (
    <div className="space-y-3">
      <section className={card} aria-label={t("inventory.stock.current")}>
        <h3 className={title}>
          <Package className="h-4 w-4 text-primary" aria-hidden />
          {t("inventory.stock.current")}
        </h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <bdi dir="ltr" className={cn("text-4xl font-extrabold leading-none tabular-nums whitespace-nowrap", stock < 0 && "text-destructive")}>
            {stock}
          </bdi>
          <span className="min-w-0 flex-1 text-sm font-bold">{t(`units.${product.unit}` as any)}</span>
          <Button type="button" onClick={onAdjust}>
            {t("inventory.form.adjust")}
          </Button>
        </div>
        {oversold > 0 && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm font-bold text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{t("inventory.edit.oversoldAlert", { count: oversold })}</span>
            <Button type="button" variant="outline" size="sm" className="bg-background" onClick={onAdjust}>
              {t("inventory.edit.correct")}
            </Button>
          </div>
        )}
      </section>

      <section className={card} aria-label={t("inventory.minStock")}>
        <h3 className={title}>
          <Bell className="h-4 w-4 text-primary" aria-hidden />
          {t("inventory.edit.lowStockTitle")}
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="minStock">{t("inventory.minStock")}</Label>
            <Input id="minStock" type="number" min="0" step={minStockStep} aria-describedby="minStock-help" {...minStockReg} />
            {minStockError && <p className="text-sm text-destructive">{t(minStockError.message as never)}</p>}
          </div>
          <p id="minStock-help" className="text-xs text-muted-foreground sm:self-end sm:pb-2.5">
            {t("inventory.minStockHelp")}
          </p>
        </div>
      </section>

      <section className={card} aria-label={t("inventory.form.buyPrice")}>
        <h3 className={title}>
          <Receipt className="h-4 w-4 text-primary" aria-hidden />
          {t("inventory.edit.buyCostTitle")}
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold text-muted-foreground">{t("inventory.form.avgCost")}</p>
            <bdi dir="ltr" className="text-base font-extrabold tabular-nums whitespace-nowrap">{product.avgCost != null ? formatCurrency(product.avgCost) : "—"}</bdi>
          </div>
          <div>
            <p className="text-xs font-bold text-muted-foreground">{t("inventory.form.lastCost")}</p>
            <bdi dir="ltr" className="text-base font-extrabold tabular-nums whitespace-nowrap">{product.lastCost != null ? formatCurrency(product.lastCost) : "—"}</bdi>
          </div>
        </div>
      </section>

      <section className={card} aria-label={t("inventory.edit.latestMoves")}>
        <h3 className={title}>
          <ArrowUpDown className="h-4 w-4 text-primary" aria-hidden />
          {t("inventory.edit.latestMoves")}
          <Button type="button" variant="link" size="sm" className="ms-auto h-auto p-0" onClick={() => setFullLog((v) => !v)}>
            {fullLog ? t("inventory.edit.hideLog") : t("inventory.edit.viewLog")}
          </Button>
        </h3>
        {data && latest.length === 0 && <p className="text-xs text-muted-foreground">{t("inventory.stock.noMovements")}</p>}
        {latest.length > 0 && (
          <ol className="relative ms-2 space-y-3 border-s-2 ps-4">
            {latest.map((m) => (
              <li key={m.id} className="relative">
                <span className="absolute -start-[25px] top-1.5 h-3 w-3 rounded-full border-2 border-card bg-primary" aria-hidden />
                <time className="block text-xs text-muted-foreground">
                  <bdi dir="ltr" className="whitespace-nowrap tabular-nums">{new Date(m.created_at).toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" })}</bdi> · {t(movementLabelKey(m.reason, m.sub_reason) as any)}
                </time>
                <bdi dir="ltr" className={cn("text-base font-extrabold tabular-nums whitespace-nowrap", m.qty_change > 0 ? "text-success" : "text-destructive")}>
                  {m.qty_change > 0 ? "+" : ""}
                  {m.qty_change}
                </bdi>
              </li>
            ))}
          </ol>
        )}
      </section>

      {fullLog && (
        <section className={card}>
          <ProductStockTab productId={product.id} version={version} onAdjust={onAdjust} />
        </section>
      )}
    </div>
  );
}
