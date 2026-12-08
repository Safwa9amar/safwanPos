"use client";

import { Globe, Store, Truck } from "lucide-react";
import type { UseFormRegisterReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { currencyLabel } from "@/lib/money";
import { profitOf, QUICK_MARKUPS } from "@/lib/product-add";
import { cn } from "@/lib/utils";
import { PriceMargin, SignedMoney } from "./price-margin";

interface Props {
  costReg: UseFormRegisterReturn;
  tillReg: UseFormRegisterReturn;
  onlineReg: UseFormRegisterReturn;
  errors: { costPrice?: { message?: string }; price?: unknown; onlinePrice?: { message?: string } };
  cost: number | null;
  tillPrice: number;
  onlinePrice: number;
  /** Translated unit name ("Piece"), for the profit line. */
  unitLabel: string;
  onQuick: (pct: number) => void;
}

const box = "rounded-xl border-[1.5px] bg-background p-3 transition-colors focus-within:ring-2 focus-within:ring-ring/40";
const label = "mb-1.5 flex items-center gap-1.5 text-xs font-extrabold";
const input = "h-11 border-0 bg-transparent px-0 text-xl font-extrabold tabular-nums shadow-none focus-visible:ring-0 focus-visible:ring-offset-0";
const hint = "mt-1 min-h-[1rem] text-xs text-muted-foreground";

/** Buy / till / Blink price boxes, quick profit chips and the live profit line of the add sheet. */
export function ProductAddPrices({ costReg, tillReg, onlineReg, errors, cost, tillPrice, onlinePrice, unitLabel, onQuick }: Props) {
  const { t, language } = useTranslation();
  const unit = currencyLabel(language);
  const profit = profitOf(cost, tillPrice);
  const errText = (m?: string) => (m ? t(m as never, { defaultValue: m }) : "");

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={box}>
          <Label htmlFor="costPrice" className={label}>
            <Truck className="h-3.5 w-3.5" aria-hidden />
            <span>{t("inventory.form.buyPrice")}</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </Label>
          <Input id="costPrice" dir="ltr" type="number" step="0.01" min="0" placeholder="0" className={input} {...costReg} />
          <p className={hint}>
            {errors.costPrice ? <span className="font-semibold text-destructive">{errText(errors.costPrice.message)}</span> : t("inventory.edit.optional")}
          </p>
        </div>

        <div className={cn(box, "border-foreground/70")}>
          <Label htmlFor="price" className={label}>
            <Store className="h-3.5 w-3.5" aria-hidden />
            <span>{t("inventory.form.tillPrice")}</span>
            <span className="text-primary" aria-hidden>*</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </Label>
          <Input id="price" dir="ltr" type="number" step="0.01" min="0" required placeholder="0" className={input} {...tillReg} />
          <p className={hint}>
            {errors.price ? <span className="font-semibold text-destructive">{t("inventory.form.tillRequired")}</span> : t("inventory.add.tillHint")}
          </p>
        </div>

        <div className={cn(box, "border-primary/60 bg-primary/5")}>
          <Label htmlFor="onlinePrice" className={cn(label, "text-primary")}>
            <Globe className="h-3.5 w-3.5" aria-hidden />
            <span>{t("inventory.edit.blinkPrice")}</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </Label>
          <Input id="onlinePrice" dir="ltr" type="number" step="0.01" placeholder={t("inventory.add.blinkPlaceholder")} className={input} {...onlineReg} />
          <div className={cn(hint, "flex flex-col gap-1")}>
            {errors.onlinePrice ? (
              <span className="font-semibold text-destructive">{errText(errors.onlinePrice.message)}</span>
            ) : (
              <span>{t("inventory.add.blinkHint")}</span>
            )}
            {onlinePrice > 0 && <PriceMargin price={onlinePrice} cost={cost} basis="cost" />}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="me-1 text-xs font-bold text-muted-foreground">{t("inventory.add.quickProfit")}</span>
        {QUICK_MARKUPS.map((pct) => (
          <button
            key={pct}
            type="button"
            onClick={() => onQuick(pct)}
            aria-label={t("inventory.add.quickAria", { pct })}
            className="press rounded-full border-[1.5px] bg-background px-3 py-1 text-xs font-bold tabular-nums transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <bdi dir="ltr">+{pct}%</bdi>
          </button>
        ))}
      </div>

      <div
        role="status"
        className={cn(
          "mt-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold transition-colors",
          profit.state === "profit" && "bg-success/10 text-success",
          profit.state === "loss" && "bg-destructive/10 text-destructive",
          profit.state === "unknown" && "bg-muted text-muted-foreground"
        )}
      >
        {profit.state === "unknown" ? (
          <span>{t("inventory.add.profitHint")}</span>
        ) : (
          <>
            <span>{profit.state === "profit" ? t("inventory.add.profitPer", { unit: unitLabel }) : t("inventory.add.below")}</span>
            <span className="ms-auto inline-flex items-center gap-1.5 whitespace-nowrap text-base font-extrabold tabular-nums">
              <SignedMoney amount={profit.amount} />
              {profit.state === "profit" && (
                <>
                  <span aria-hidden>·</span>
                  <bdi dir="ltr">{profit.pct}%</bdi>
                </>
              )}
            </span>
          </>
        )}
      </div>
    </>
  );
}
