"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/context/auth-context";
import { useSaveTillSettings } from "@/hooks/use-till-settings";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { parsePrefixes, type TillSettings } from "@/lib/till-settings";
import { usePermission } from "@/hooks/use-permission";

const Schema = z
  .object({
    priceEdit: z.enum(["managers", "everyone"]),
    maxDiscountPercent: z.number({ invalid_type_error: "settings.till.error.percent" }).int("settings.till.error.percent").min(0, "settings.till.error.percent").max(100, "settings.till.error.percent"),
    scaleEnabled: z.boolean(),
    scalePrefixes: z.string(),
    scaleValue: z.enum(["weight", "price"]),
    requireSession: z.boolean(),
  })
  .superRefine((v, ctx) => {
    // Every typed prefix must be a number from 20 to 29, and at least one when the scale is on.
    const typed = v.scalePrefixes.split(/[,\s;]+/).filter(Boolean);
    if (parsePrefixes(v.scalePrefixes).length !== new Set(typed).size || (v.scaleEnabled && typed.length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["scalePrefixes"], message: "settings.till.error.prefixes" });
    }
  });

type FormValues = z.infer<typeof Schema>;

const valuesOf = (s: TillSettings): FormValues => ({
  priceEdit: s.priceEdit,
  maxDiscountPercent: s.maxDiscountPercent,
  scaleEnabled: s.scaleEnabled,
  scalePrefixes: s.scalePrefixes.join(", "),
  scaleValue: s.scaleValue,
  requireSession: s.requireSession,
});

/** The till rules of the store: who may change prices (and how far) and the scale barcodes. `settings` is the live snapshot. */
export function TillSettingsForm({ settings }: { settings: TillSettings }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const save = useSaveTillSettings();
  const canEdit = usePermission("settings");

  const form = useForm<FormValues>({ resolver: zodResolver(Schema), defaultValues: valuesOf(settings) });
  const { control, register, handleSubmit, reset, watch, formState } = form;

  // A fresh answer (or the change just saved) arrives after the first render: show it unless the person is typing.
  useEffect(() => {
    if (!formState.isDirty) reset(valuesOf(settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const onSubmit = async (data: FormValues) => {
    const result = await save({
      priceEdit: data.priceEdit,
      maxDiscountPercent: data.maxDiscountPercent,
      scaleEnabled: data.scaleEnabled,
      scalePrefixes: parsePrefixes(data.scalePrefixes).length > 0 ? parsePrefixes(data.scalePrefixes) : ["20"],
      scaleValue: data.scaleValue,
      requireSession: data.requireSession,
    });
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("settings.till.saveFailed"), description: result.code === "forbidden" ? t("settings.till.forbidden") : result.error || t("errors.unknown") });
      return;
    }
    reset(data);
    toast(
      result.status === "queued"
        ? { title: t("settings.till.savedOffline"), description: t("settings.till.savedOfflineDescription") }
        : { title: t("settings.till.saved"), description: t("settings.till.savedDescription") }
    );
  };

  const priceEdit = watch("priceEdit");
  const scaleOn = watch("scaleEnabled");
  const err = (message?: string) =>
    message ? (
      <p className="text-sm font-medium text-destructive" role="alert">
        {t(message)}
      </p>
    ) : null;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-8" noValidate>
      <section>
        <h3 className="text-lg font-medium">{t("settings.till.priceTitle")}</h3>
        <Separator className="my-2" />
        <p className="text-sm text-muted-foreground">{t("settings.till.priceDescription")}</p>
        <div className="mt-4 space-y-5">
          <Controller
            control={control}
            name="priceEdit"
            render={({ field }) => (
              <RadioGroup value={field.value} onValueChange={field.onChange} disabled={!canEdit} className="gap-3">
                <div className="flex items-start gap-3">
                  <RadioGroupItem value="managers" id="price-managers" className="mt-1" />
                  <Label htmlFor="price-managers" className="font-normal leading-snug">{t("settings.till.priceManagers")}</Label>
                </div>
                <div className="flex items-start gap-3">
                  <RadioGroupItem value="everyone" id="price-everyone" className="mt-1" />
                  <Label htmlFor="price-everyone" className="font-normal leading-snug">{t("settings.till.priceEveryone")}</Label>
                </div>
              </RadioGroup>
            )}
          />
          <div className="space-y-2">
            <Label htmlFor="maxDiscountPercent">{t("settings.till.maxDiscount")}</Label>
            <div className="flex items-center gap-2">
              <Input id="maxDiscountPercent" type="number" inputMode="numeric" min={0} max={100} step={1} dir="ltr" className="max-w-[8rem]" disabled={!canEdit || priceEdit !== "everyone"} aria-invalid={Boolean(formState.errors.maxDiscountPercent)} {...register("maxDiscountPercent", { valueAsNumber: true })} />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
            <p className="text-sm text-muted-foreground">{t("settings.till.maxDiscountHelp")}</p>
            {err(formState.errors.maxDiscountPercent?.message)}
          </div>
        </div>
      </section>

      <section>
        <h3 className="text-lg font-medium">{t("settings.till.scaleTitle")}</h3>
        <Separator className="my-2" />
        <p className="text-sm text-muted-foreground">{t("settings.till.scaleDescription")}</p>
        <div className="mt-4 space-y-5">
          <Controller
            control={control}
            name="scaleEnabled"
            render={({ field }) => (
              <div className="flex items-center gap-3">
                <Switch id="scaleEnabled" checked={field.value} onCheckedChange={field.onChange} disabled={!canEdit} />
                <Label htmlFor="scaleEnabled" className="font-normal">{t("settings.till.scaleEnabled")}</Label>
              </div>
            )}
          />
          <div className="space-y-2">
            <Label htmlFor="scalePrefixes">{t("settings.till.scalePrefixes")}</Label>
            <Input id="scalePrefixes" dir="ltr" className="max-w-xs" placeholder="20, 21" disabled={!canEdit || !scaleOn} aria-invalid={Boolean(formState.errors.scalePrefixes)} {...register("scalePrefixes")} />
            <p className="text-sm text-muted-foreground">{t("settings.till.scalePrefixesHelp")}</p>
            {err(formState.errors.scalePrefixes?.message)}
          </div>
          <div className="space-y-2">
            <Label>{t("settings.till.scaleValue")}</Label>
            <Controller
              control={control}
              name="scaleValue"
              render={({ field }) => (
                <RadioGroup value={field.value} onValueChange={field.onChange} disabled={!canEdit || !scaleOn} className="gap-3">
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="weight" id="scale-weight" className="mt-1" />
                    <Label htmlFor="scale-weight" className="font-normal leading-snug">{t("settings.till.scaleWeight")}</Label>
                  </div>
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="price" id="scale-price" className="mt-1" />
                    <Label htmlFor="scale-price" className="font-normal leading-snug">{t("settings.till.scalePrice")}</Label>
                  </div>
                </RadioGroup>
              )}
            />
            <p className="text-sm text-muted-foreground">{t("settings.till.scaleFormatHelp")}</p>
          </div>
        </div>
      </section>

      <section>
        <h3 className="text-lg font-medium">{t("cash.setting.title")}</h3>
        <Separator className="my-2" />
        <div className="mt-4 space-y-2">
          <Controller
            control={control}
            name="requireSession"
            render={({ field }) => (
              <div className="flex items-center gap-3">
                <Switch id="requireSession" checked={field.value} onCheckedChange={field.onChange} disabled={!canEdit} />
                <Label htmlFor="requireSession" className="font-normal">{t("cash.setting.require")}</Label>
              </div>
            )}
          />
          <p className="text-sm text-muted-foreground">{t("cash.setting.requireHelp")}</p>
        </div>
      </section>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={formState.isSubmitting}>
            {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("inventory.save")}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("settings.till.readOnly")}</p>
      )}
    </form>
  );
}
