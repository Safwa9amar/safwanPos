"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { upsertCompanyProfile } from "@/app/settings/invoice/actions";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { INVOICE_SNAP_KEY, invoiceBody, invoicePatch } from "@/lib/offline/invoice-profile";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/context/auth-context";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_VAT_RATE } from "@/lib/vat";
import { DEFAULT_STAMP_RATE } from "@/lib/invoice/stamp-duty";
import { isValidInvoicePrefix } from "@/lib/invoice/number";

const ProfileSchema = z.object({
    address: z.string().optional(),
    email: z.string().email().optional().or(z.literal('')),
    website: z.string().url().optional().or(z.literal('')),
    taxId1Label: z.string().optional(),
    taxId1Value: z.string().optional(),
    taxId2Label: z.string().optional(),
    taxId2Value: z.string().optional(),
    taxId3Label: z.string().optional(),
    taxId3Value: z.string().optional(),
    taxId4Label: z.string().optional(),
    taxId4Value: z.string().optional(),
    invoicePrefix: z.string(),
    stampMode: z.enum(["none", "cash"]),
    // Typed text, like the VAT rate; checked below only when the stamp is on.
    stampRate: z.string(),
    stampMin: z.string(),
    stampMax: z.string(),
    invoiceTitle: z.string().optional(),
    invoiceFooter: z.string().optional(),
    vatIncluded: z.boolean(),
    // Kept as typed text so an empty box can be told apart from 0; checked below only when VAT is on.
    vatRate: z.string(),
}).superRefine((v, ctx) => {
    if (!isValidInvoicePrefix(v.invoicePrefix)) ctx.addIssue({ code: "custom", path: ["invoicePrefix"], message: "settings.invoice.prefixInvalid" });
    if (v.stampMode === "cash") {
        const num = (s: string) => Number(s.trim().replace(",", "."));
        const rate = num(v.stampRate);
        if (v.stampRate.trim() === "" || !Number.isFinite(rate) || rate < 0 || rate > 100) ctx.addIssue({ code: "custom", path: ["stampRate"], message: "settings.invoice.stampRateInvalid" });
        const min = v.stampMin.trim() === "" ? 0 : num(v.stampMin);
        if (!Number.isFinite(min) || min < 0) ctx.addIssue({ code: "custom", path: ["stampMin"], message: "settings.invoice.stampAmountInvalid" });
        if (v.stampMax.trim() !== "") {
            const max = num(v.stampMax);
            if (!Number.isFinite(max) || max < 0) ctx.addIssue({ code: "custom", path: ["stampMax"], message: "settings.invoice.stampAmountInvalid" });
        }
    }
    if (!v.vatIncluded) return;
    const n = Number(v.vatRate.replace(",", "."));
    if (v.vatRate.trim() === "" || !Number.isFinite(n) || n < 0 || n > 100 || !/^\d+([.,]\d{1,2})?$/.test(v.vatRate.trim())) {
        ctx.addIssue({ code: "custom", path: ["vatRate"], message: "settings.invoice.vatRateInvalid" });
    }
});

type FormValues = z.infer<typeof ProfileSchema>;

const valuesOf = (p: CompanyProfile): FormValues => ({
  address: p.address ?? "",
  email: p.email ?? "",
  website: p.website ?? "",
  taxId1Label: p.taxId1Label ?? "",
  taxId1Value: p.taxId1Value ?? "",
  taxId2Label: p.taxId2Label ?? "",
  taxId2Value: p.taxId2Value ?? "",
  taxId3Label: p.taxId3Label ?? "",
  taxId3Value: p.taxId3Value ?? "",
  taxId4Label: p.taxId4Label ?? "",
  taxId4Value: p.taxId4Value ?? "",
  invoicePrefix: p.invoicePrefix ?? "",
  stampMode: p.stampMode === "cash" ? "cash" : "none",
  stampRate: String(p.stampRate ?? DEFAULT_STAMP_RATE),
  stampMin: p.stampMin ? String(p.stampMin) : "",
  stampMax: p.stampMax !== null && p.stampMax !== undefined ? String(p.stampMax) : "",
  invoiceTitle: p.invoiceTitle ?? "",
  invoiceFooter: p.invoiceFooter ?? "",
  vatIncluded: p.vatMode === "included",
  vatRate: String(p.vatRate ?? DEFAULT_VAT_RATE),
});

/** `profile` comes from the `settings.invoice` snapshot (live: it changes when a fresh answer or a waiting change lands). */
export function InvoiceSettingsForm({ profile: initialProfile }: { profile: CompanyProfile }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const queueApiCall = useQueueApiCall();

  // Every column on `CompanyProfile` is nullable, but the form fields are
  // `string | undefined`. Coerce nulls to "" so react-hook-form receives
  // controlled values rather than nulls.
  const form = useForm<FormValues>({ resolver: zodResolver(ProfileSchema), defaultValues: valuesOf(initialProfile) });

  const { formState, register, handleSubmit, reset, watch, setValue } = form;
  const vatIncluded = watch("vatIncluded");
  const stampMode = watch("stampMode");

  // A fresh answer (or the change just saved) arrives after the first render: show it unless the person is typing.
  useEffect(() => {
    if (!formState.isDirty) reset(valuesOf(initialProfile));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProfile]);

  const onSubmit = async (data: FormValues) => {
    if (!user) {
        toast({ variant: "destructive", title: t('settings.invoice.authError') });
        return;
    }
    const rate = Number(data.vatRate.replace(",", "."));
    const toNum = (s: string) => Number(s.trim().replace(",", "."));
    const stampOn = data.stampMode === "cash";
    const { stampRate, stampMin, stampMax, ...rest } = data;
    const values = {
      ...rest,
      vatRate: rate,
      invoicePrefix: data.invoicePrefix.trim(),
      stampMode: data.stampMode,
      // The rate / limits are kept as they were when the stamp is off (only the mode is sent then).
      ...(stampOn ? { stampRate: toNum(stampRate), stampMin: stampMin.trim() === "" ? 0 : toNum(stampMin), stampMax: stampMax.trim() === "" ? null : toNum(stampMax) } : {}),
    };
    const formData = new FormData();
    Object.entries(values).forEach(([key, value]) => {
      if (value !== null && value !== undefined && value !== "" && value !== false) {
        formData.append(key, String(value));
      }
    });
    formData.set("vatIncluded", String(data.vatIncluded));
    // A stamp ceiling is optional: a missing field means "no ceiling" (the server action sends null).
    // A rate of 0 is a real answer, not "empty".
    if (data.vatIncluded && rate === 0) formData.append("vatRate", "0");

    // Online: the same server action as before. Offline (or the network fails): `PUT /pos/settings` is queued and the form shows the change at once.
    const result = await queueApiCall({
      method: "PUT",
      path: "/pos/settings",
      body: invoiceBody(values),
      label: { key: "settings.invoice.sync_label" },
      direct: () => upsertCompanyProfile(formData),
      optimistic: invoicePatch(values),
      invalidates: [INVOICE_SNAP_KEY],
      minRole: "perm:any:settings,repairs",
    });

    if (result.status === "failed") {
      toast({ variant: "destructive", title: t('settings.invoice.saveFailed'), description: result.error || t('errors.unknown') });
      return;
    }
    reset(data);
    toast(
      result.status === "queued"
        ? { title: t('settings.invoice.savedOffline'), description: t('settings.invoice.savedOfflineDescription') }
        : { title: t('settings.invoice.saved'), description: t('settings.invoice.savedDescription') }
    );
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
      <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.companyInfo')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription>{t('settings.invoice.storeFromBlink')}</AlertDescription>
            </Alert>
            <div className="grid md:grid-cols-3 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="storeName">{t('settings.invoice.companyName')}</Label>
                    <Input id="storeName" value={initialProfile?.name ?? ""} readOnly disabled />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="storePhone">{t('settings.invoice.phone')}</Label>
                    <Input id="storePhone" value={initialProfile?.phone ?? ""} readOnly disabled dir="ltr" />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="storeLogo">{t('settings.invoice.logo')}</Label>
                    {initialProfile?.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img id="storeLogo" src={initialProfile.logoUrl} alt="" className="h-10 w-10 rounded object-cover" />
                    ) : (
                        <Input id="storeLogo" value="" readOnly disabled />
                    )}
                </div>
            </div>
            <div className="space-y-2">
                <Label htmlFor="address">{t('settings.invoice.address')}</Label>
                <Textarea id="address" {...register("address")} placeholder={t('settings.invoice.addressPlaceholder')} />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="email">{t('settings.invoice.email')}</Label>
                    <Input id="email" type="email" dir="ltr" {...register("email")} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="website">{t('settings.invoice.website')}</Label>
                    <Input id="website" dir="ltr" {...register("website")} placeholder="https://yourcompany.com" />
                </div>
            </div>
        </div>
      </div>
      
       <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.invoiceDetails')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <div className="grid md:grid-cols-2 gap-4">
                 <div className="space-y-2">
                    <Label htmlFor="invoiceTitle">{t('settings.invoice.invoiceTitle')}</Label>
                    <Input id="invoiceTitle" {...register("invoiceTitle")} placeholder={t('settings.invoice.invoiceTitlePlaceholder')} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="invoiceFooter">{t('settings.invoice.footer')}</Label>
                    <Textarea id="invoiceFooter" {...register("invoiceFooter")} placeholder={t('settings.invoice.footerPlaceholder')}/>
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId1Label')}</Label>
                    <Input {...register("taxId1Label")} placeholder={t('settings.invoice.taxLabelPlaceholder1')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId1Value')}</Label>
                    <Input {...register("taxId1Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId2Label')}</Label>
                    <Input {...register("taxId2Label")} placeholder={t('settings.invoice.taxLabelPlaceholder2')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId2Value')}</Label>
                    <Input {...register("taxId2Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId3Label')}</Label>
                    <Input {...register("taxId3Label")} placeholder={t('settings.invoice.taxLabelPlaceholder3')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId3Value')}</Label>
                    <Input {...register("taxId3Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
             <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId4Label')}</Label>
                    <Input {...register("taxId4Label")} placeholder={t('settings.invoice.taxLabelPlaceholder4')} />
                </div>
                <div className="space-y-2">
                    <Label>{t('settings.invoice.taxId4Value')}</Label>
                    <Input {...register("taxId4Value")} placeholder={t('settings.invoice.taxValuePlaceholder')} />
                </div>
            </div>
            <div className="space-y-2 max-w-xs">
                <Label htmlFor="invoicePrefix">{t('settings.invoice.prefix')}</Label>
                <Input id="invoicePrefix" dir="ltr" maxLength={8} placeholder="FA" {...register("invoicePrefix")} />
                <p className="text-xs text-muted-foreground">{t('settings.invoice.prefixHelp')}</p>
                {formState.errors.invoicePrefix && <p className="text-sm text-destructive">{t('settings.invoice.prefixInvalid')}</p>}
            </div>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.vatTitle')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <div className="flex items-center justify-between gap-4">
                <Label htmlFor="vatIncluded">{t('settings.invoice.vatIncluded')}</Label>
                <Switch id="vatIncluded" checked={vatIncluded} onCheckedChange={(on) => setValue("vatIncluded", on, { shouldDirty: true })} />
            </div>
            {vatIncluded && (
                <div className="space-y-2 max-w-xs">
                    <Label htmlFor="vatRate">{t('settings.invoice.vatRate')}</Label>
                    <div className="flex items-center gap-2">
                        <Input id="vatRate" type="text" inputMode="decimal" dir="ltr" className="tabular-nums" {...register("vatRate")} />
                        <span aria-hidden>%</span>
                    </div>
                    {formState.errors.vatRate && <p className="text-sm text-destructive">{t('settings.invoice.vatRateInvalid')}</p>}
                </div>
            )}
            <p className="text-sm text-muted-foreground">{t('settings.invoice.vatHelp')}</p>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-medium">{t('settings.invoice.stampTitle')}</h3>
        <Separator className="my-2" />
        <div className="space-y-4 mt-4">
            <div className="space-y-2 max-w-xs">
                <Label htmlFor="stampMode">{t('settings.invoice.stampMode')}</Label>
                <Select value={stampMode} onValueChange={(v) => setValue("stampMode", v as "none" | "cash", { shouldDirty: true })}>
                    <SelectTrigger id="stampMode"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="none">{t('settings.invoice.stampNone')}</SelectItem>
                        <SelectItem value="cash">{t('settings.invoice.stampCash')}</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            {stampMode === "cash" && (
                <div className="grid md:grid-cols-3 gap-4">
                    <div className="space-y-2">
                        <Label htmlFor="stampRate">{t('settings.invoice.stampRate')}</Label>
                        <div className="flex items-center gap-2">
                            <Input id="stampRate" type="text" inputMode="decimal" dir="ltr" className="tabular-nums" {...register("stampRate")} />
                            <span aria-hidden>%</span>
                        </div>
                        {formState.errors.stampRate && <p className="text-sm text-destructive">{t('settings.invoice.stampRateInvalid')}</p>}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="stampMin">{t('settings.invoice.stampMin')}</Label>
                        <Input id="stampMin" type="text" inputMode="decimal" dir="ltr" className="tabular-nums" {...register("stampMin")} />
                        {formState.errors.stampMin && <p className="text-sm text-destructive">{t('settings.invoice.stampAmountInvalid')}</p>}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="stampMax">{t('settings.invoice.stampMax')}</Label>
                        <Input id="stampMax" type="text" inputMode="decimal" dir="ltr" className="tabular-nums" placeholder={t('settings.invoice.stampMaxPlaceholder')} {...register("stampMax")} />
                        {formState.errors.stampMax && <p className="text-sm text-destructive">{t('settings.invoice.stampAmountInvalid')}</p>}
                    </div>
                </div>
            )}
            <p className="text-sm text-muted-foreground">{t('settings.invoice.stampHelp')}</p>
        </div>
      </div>

      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
        {t("inventory.save")}
      </Button>
    </form>
  );
}
