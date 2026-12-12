"use client";

import { useEffect, useState } from "react";
import { Boxes, PlusCircle, ScanBarcode, Trash2 } from "lucide-react";
import { useFieldArray, type FieldErrors, type UseFormReturn } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { cartonCharge } from "@/lib/carton";
import { currencyLabel, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** The form values this section reads and writes (a subset of the product form). */
export interface CartonFields {
  packQty?: number | null;
  packPrice?: number | null;
  packBarcodes: { value: string }[];
}

interface Props {
  // The product form's own object; only the carton fields are touched.
  form: UseFormReturn<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Open from the start (a product that already has a carton). */
  defaultOpen?: boolean;
}

/** "Carton / الكرتونة": units per carton, carton price and the codes printed on the carton. Collapsed unless it is in use or has an error. */
export function ProductCartonSection({ form, defaultOpen = false }: Props) {
  const { t, language } = useTranslation();
  const { register, control, watch, formState } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "packBarcodes" });
  const errors = formState.errors as FieldErrors<CartonFields>;
  const hasError = !!(errors.packQty || errors.packPrice || errors.packBarcodes);
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (hasError) setOpen(true);
  }, [hasError]);

  const qty = Number(watch("packQty"));
  const price = Number(watch("packPrice"));
  const rows = (watch("packBarcodes") as { value: string }[] | undefined) ?? [];
  const lastFilled = (rows[fields.length - 1]?.value ?? "").trim() !== "";
  const valid = qty > 0 && price > 0;
  const charge = valid ? cartonCharge(price, qty) : null;
  const errText = (m?: string) => (m ? t(m as never, { defaultValue: m }) : "");
  const unit = currencyLabel(language);

  return (
    <details open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="group rounded-2xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-extrabold [&::-webkit-details-marker]:hidden">
        <Boxes className="h-4 w-4 text-primary" aria-hidden />
        {t("inventory.carton.title")}
        <span className="text-xs font-semibold text-muted-foreground">{t("inventory.edit.optional")}</span>
        <span className="ms-auto text-xs font-semibold text-muted-foreground transition-transform group-open:rotate-180" aria-hidden>▾</span>
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-xs text-muted-foreground">{t("inventory.carton.hint")}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="packQty">{t("inventory.carton.qty")}</Label>
            <Input id="packQty" dir="ltr" type="number" inputMode="decimal" min="0" step="1" placeholder="24" className="h-10 font-bold tabular-nums" {...register("packQty")} />
            {errors.packQty && <p className="text-xs font-semibold text-destructive">{errText(errors.packQty.message)}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="packPrice" className="flex items-center">
              <span>{t("inventory.carton.price")}</span>
              <span className="ms-auto text-xs font-semibold text-muted-foreground">{unit}</span>
            </Label>
            <Input id="packPrice" dir="ltr" type="number" inputMode="decimal" min="0" step="0.01" className="h-10 font-bold tabular-nums" {...register("packPrice")} />
            {errors.packPrice && <p className="text-xs font-semibold text-destructive">{errText(errors.packPrice.message)}</p>}
          </div>
        </div>

        {charge && (
          <div role="status" className="rounded-xl bg-muted px-3 py-2 text-xs font-semibold">
            <p>{t("inventory.carton.unitInside", { price: formatMoney(charge.unit, language) })}</p>
            {!charge.exact && <p className="mt-0.5 text-warning">{t("inventory.carton.uneven", { total: formatMoney(charge.total, language) })}</p>}
          </div>
        )}

        <div className="space-y-2">
          <Label>{t("inventory.carton.codes")}</Label>
          {fields.map((field, index) => {
            const empty = (rows[index]?.value ?? "").trim() === "";
            return (
              <div key={field.id} className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  {empty && <ScanBarcode className="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />}
                  <Input
                    {...register(`packBarcodes.${index}.value`)}
                    inputMode="numeric"
                    data-numpad="off"
                    placeholder={t("inventory.carton.scan")}
                    className={cn(empty && "ps-10 text-center")}
                    // A scanner's Enter must not save a half-filled product.
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.preventDefault();
                    }}
                  />
                </div>
                <Button type="button" variant="ghost" size="icon" onClick={() => (fields.length > 1 ? remove(index) : form.setValue(`packBarcodes.${index}.value`, ""))} aria-label={t("inventory.add.removeBarcode")}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            );
          })}
          {lastFilled && (
            <Button type="button" variant="outline" size="sm" onClick={() => append({ value: "" })}>
              <PlusCircle className="me-2 h-4 w-4" /> {t("inventory.carton.addCode")}
            </Button>
          )}
          {errors.packBarcodes && (
            <p className="text-sm font-semibold text-destructive">{errText((errors.packBarcodes.message || errors.packBarcodes.root?.message) as string | undefined)}</p>
          )}
        </div>
      </div>
    </details>
  );
}
