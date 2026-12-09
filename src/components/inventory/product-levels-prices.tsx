"use client";

import type { UseFormRegisterReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { currencyLabel } from "@/lib/money";

interface Props {
  semiReg: UseFormRegisterReturn;
  wholesaleReg: UseFormRegisterReturn;
  errors: { price2?: { message?: string }; price3?: { message?: string } };
  tillPrice: number;
  semi: number;
  wholesale: number;
}

const box = "rounded-xl border bg-background p-2.5";
const label = "mb-1 flex items-center gap-1.5 text-xs font-extrabold";
const input = "h-9 text-base font-bold tabular-nums";

/** Two optional, compact price fields next to the till price: semi-wholesale (level 2) and wholesale (level 3). A level above the till price only warns. */
export function ProductLevelsPrices({ semiReg, wholesaleReg, errors, tillPrice, semi, wholesale }: Props) {
  const { t, language } = useTranslation();
  const unit = currencyLabel(language);
  const errText = (m?: string) => (m ? t(m as never, { defaultValue: m }) : "");
  const field = (id: string, text: string, reg: UseFormRegisterReturn, err: { message?: string } | undefined, value: number) => (
    <div className={box}>
      <Label htmlFor={id} className={label}>
        <span>{text}</span>
        <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
      </Label>
      <Input id={id} dir="ltr" type="number" step="0.01" min="0" placeholder={t("inventory.edit.optional")} className={input} {...reg} />
      {err ? (
        <p className="mt-1 text-xs font-semibold text-destructive">{errText(err.message)}</p>
      ) : tillPrice > 0 && value > tillPrice ? (
        <p className="mt-1 text-xs font-semibold text-warning" role="status">{t("inventory.levels.higher")}</p>
      ) : null}
    </div>
  );
  return (
    <div className="mt-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("price2", t("inventory.levels.semi"), semiReg, errors.price2, semi)}
        {field("price3", t("inventory.levels.wholesale"), wholesaleReg, errors.price3, wholesale)}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{t("inventory.levels.hint")}</p>
    </div>
  );
}
