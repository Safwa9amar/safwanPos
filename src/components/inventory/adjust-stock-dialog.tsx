"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import type { AdjustStockBody } from "@/lib/blink/types/inventory";
import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS } from "@/lib/inventory";
import { cn } from "@/lib/utils";

const emptyToUndefined = (v: unknown) => (v === "" || v == null || Number.isNaN(v) ? undefined : v);

const Schema = z
  .object({
    direction: z.enum(["in", "out"]),
    qty: z.coerce.number({ invalid_type_error: "Enter a quantity" }).positive("Enter a quantity greater than 0").max(1_000_000),
    reason: z.string().min(1),
    unitCost: z.preprocess(emptyToUndefined, z.coerce.number().positive().max(100_000_000).optional()),
    expiry: z.string().optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine(
    (v) => (v.direction === "in" ? (ADJUST_IN_REASONS as readonly string[]) : (ADJUST_OUT_REASONS as readonly string[])).includes(v.reason),
    { path: ["reason"], message: "Pick a reason" },
  );
type Values = z.infer<typeof Schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: { id: string; name: string; unit: string; stock: number; lastCost: number | null };
  /** Called with the new stock after a successful adjustment. */
  onDone: (stock: number) => void;
}

export function AdjustStockDialog({ open, onOpenChange, product, onDone }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const ops = useCatalogOps();
  const weighed = isWeightedUnit(product.unit);

  const form = useForm<Values>({
    resolver: zodResolver(Schema),
    defaultValues: { direction: "in", qty: undefined as unknown as number, reason: ADJUST_IN_REASONS[0], unitCost: undefined, expiry: "", note: "" },
  });
  const { register, watch, setValue, handleSubmit, reset, formState } = form;
  const direction = watch("direction");
  const reason = watch("reason");
  const qty = Number(watch("qty")) || 0;

  useEffect(() => {
    if (open) {
      reset({
        direction: "in",
        qty: undefined as unknown as number,
        reason: ADJUST_IN_REASONS[0],
        unitCost: product.lastCost ?? undefined,
        expiry: "",
        note: "",
      });
    }
  }, [open, product.id, product.lastCost, reset]);

  const reasons = direction === "in" ? ADJUST_IN_REASONS : ADJUST_OUT_REASONS;

  const switchDirection = (d: "in" | "out") => {
    setValue("direction", d);
    setValue("reason", (d === "in" ? ADJUST_IN_REASONS : ADJUST_OUT_REASONS)[0]);
  };

  const onSubmit = async (v: Values) => {
    const body: AdjustStockBody =
      v.direction === "in"
        ? {
            direction: "in",
            qty: v.qty,
            sub_reason: v.reason as (typeof ADJUST_IN_REASONS)[number],
            ...(v.unitCost ? { unit_cost: v.unitCost } : {}),
            ...(v.expiry ? { expiry_date: v.expiry } : {}),
            ...(v.note ? { note: v.note } : {}),
          }
        : { direction: "out", qty: v.qty, sub_reason: v.reason as (typeof ADJUST_OUT_REASONS)[number], ...(v.note ? { note: v.note } : {}) };
    const res = ops ? await ops.adjustStock(product.id, body) : { error: "not_ready" };
    if ("error" in res || !res.data) {
      const code = "error" in res ? res.error : "";
      const description = code === "offline_blocked" ? t("offline.blocked.error") : code === "not_ready" ? t("pos.tillNotReady") : code ? t(`inventory.local.err.${code}` as never) : undefined;
      toast({ variant: "destructive", title: t("inventory.stock.adjustFailed"), description });
      return;
    }
    toast({ title: t("inventory.stock.saved"), description: product.name });
    onOpenChange(false);
    onDone(res.data.stock);
  };

  const stockAfter = Math.round((product.stock + (direction === "in" ? qty : -qty)) * 1000) / 1000;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("inventory.form.adjust")}</DialogTitle>
          <DialogDescription>{product.name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("inventory.form.adjust")}>
            {(["in", "out"] as const).map((d) => (
              <Button
                key={d}
                type="button"
                variant={direction === d ? "default" : "outline"}
                className={cn(direction === d && d === "out" && "bg-destructive text-destructive-foreground hover:bg-destructive/90")}
                aria-pressed={direction === d}
                onClick={() => switchDirection(d)}
              >
                {t(d === "in" ? "inventory.stock.add" : "inventory.stock.remove")}
              </Button>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="adj-qty">{t("inventory.stock.qty")}</Label>
            <Input id="adj-qty" type="number" min="0" step={weighed ? "0.001" : "1"} {...register("qty")} />
            {formState.errors.qty && <p className="text-sm text-destructive">{formState.errors.qty.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="adj-reason">{t("inventory.stock.reasonLabel")}</Label>
            <Select value={reason} onValueChange={(r) => setValue("reason", r, { shouldValidate: true })}>
              <SelectTrigger id="adj-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reasons.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(`inventory.stock.sub.${r}` as any)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {direction === "in" && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="adj-cost">{t("inventory.form.buyPrice")}</Label>
                <Input id="adj-cost" type="number" min="0" step="0.01" {...register("unitCost")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="adj-expiry">{t("inventory.stock.expiry")}</Label>
                <Input id="adj-expiry" type="date" {...register("expiry")} />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="adj-note">{t("inventory.stock.note")}</Label>
            <Textarea id="adj-note" rows={2} maxLength={300} {...register("note")} />
          </div>

          {direction === "out" && qty > 0 && (
            <p className="text-sm text-muted-foreground">
              {t("inventory.stock.stockAfter")}: <span dir="ltr" className={cn("font-semibold", stockAfter < 0 && "text-destructive")}>{stockAfter}</span>
            </p>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("inventory.stock.cancel")}
            </Button>
            <Button type="submit" disabled={formState.isSubmitting}>
              {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("inventory.stock.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
